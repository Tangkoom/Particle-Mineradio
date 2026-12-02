//! 网易云音乐接口代理（PC 客户端明文 API）
//!
//! 前端不再通过隐藏 webview 桥接，而是把请求交给 Rust：
//! 由 reqwest 直连 `https://music.163.com`，这样既绕开浏览器的 CORS 限制，
//! 也能把 `MUSIC_U` 登录态保存在本地文件里（重启后仍然有效）。
//!
//! 接口清单与参数来自《网易云音乐 PC 客户端 API 逆向分析文档》，
//! 这里只实现项目用到的那些（登录/账号/搜索/播放地址/歌单/推荐/歌词）。

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use aes::cipher::{BlockDecrypt, BlockEncrypt, KeyInit};
use aes::cipher::generic_array::GenericArray;
use aes::Aes128;
use base64::Engine as _;
use md5::{Digest, Md5};
use reqwest::Client;
use serde_json::{json, Value};
use tauri::{Manager, State};

const ORIGIN: &str = "https://music.163.com";
/// eapi 通道（PC 客户端加密协议）
const EAPI_HOST: &str = "https://interface.music.163.com";
const EAPI_KEY: &[u8; 16] = b"e82ckenh8dichen8";
const EAPI_SEP: &str = "-36cd479b6b5-";
const APP_VER: &str = "3.1.44.205670";
const OS_VER: &str = "10.0.19045";

const UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

/// 设备指纹：eapi 服务端会用它校验登录来源是否稳定
#[derive(serde::Serialize, serde::Deserialize, Clone)]
struct Device {
  #[serde(rename = "deviceId")]
  device_id: String,
  #[serde(rename = "clientSign")]
  client_sign: String,
}

impl Device {
  fn load_or_create(path: &PathBuf) -> Self {
    if let Ok(text) = fs::read_to_string(path) {
      if let Ok(device) = serde_json::from_str::<Device>(&text) {
        return device;
      }
    }
    // 首次运行：生成一组稳定的随机指纹并落盘
    let device = Device {
      device_id: random_hex_upper(),
      client_sign: random_uuid_upper(),
    };
    if let Ok(text) = serde_json::to_string(&device) {
      let _ = fs::write(path, text);
    }
    device
  }
}

fn random_hex_upper() -> String {
  let mut seed = [0u8; 16];
  let nanos = std::time::SystemTime::now()
    .duration_since(std::time::UNIX_EPOCH)
    .map(|d| d.as_nanos())
    .unwrap_or_default();
  let bytes = nanos.to_le_bytes();
  let pid = std::process::id() as u128;
  for (index, slot) in seed.iter_mut().enumerate() {
    *slot = bytes[index % bytes.len()] ^ ((pid >> (index % 16)) as u8);
  }
  seed.iter().map(|b| format!("{b:02X}")).collect()
}

fn random_uuid_upper() -> String {
  let hex = random_hex_upper();
  format!(
    "{}-{}-{}-{}-{}",
    &hex[0..8],
    &hex[8..12],
    &hex[12..16],
    &hex[16..20],
    &hex[20..32]
  )
}

fn md5_hex(text: &str) -> String {
  let digest = Md5::digest(text.as_bytes());
  digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn hex_upper(bytes: &[u8]) -> String {
  bytes.iter().map(|b| format!("{b:02X}")).collect()
}

fn pad_pkcs7(data: &[u8]) -> Vec<u8> {
  let pad = 16 - data.len() % 16;
  let mut out = data.to_vec();
  out.extend(std::iter::repeat(pad as u8).take(pad));
  out
}

fn aes_ecb_encrypt(plain: &[u8]) -> Vec<u8> {
  let cipher = Aes128::new(GenericArray::from_slice(EAPI_KEY));
  let mut buffer = pad_pkcs7(plain);
  for chunk in buffer.chunks_mut(16) {
    cipher.encrypt_block(GenericArray::from_mut_slice(chunk));
  }
  buffer
}

fn aes_ecb_decrypt(data: &[u8]) -> Option<Vec<u8>> {
  if data.is_empty() || data.len() % 16 != 0 {
    return None;
  }
  let cipher = Aes128::new(GenericArray::from_slice(EAPI_KEY));
  let mut buffer = data.to_vec();
  for chunk in buffer.chunks_mut(16) {
    cipher.decrypt_block(GenericArray::from_mut_slice(chunk));
  }
  let pad = *buffer.last()? as usize;
  if pad == 0 || pad > 16 {
    return Some(buffer);
  }
  buffer.truncate(buffer.len() - pad);
  Some(buffer)
}

/// 网易云会话状态：HTTP 客户端 + 登录 Cookie（MUSIC_U 等）
pub struct NeteaseState {
    client: Client,
    cookie: Mutex<String>,
    session_file: PathBuf,
    device: Device,
}

impl NeteaseState {
    pub fn new(app: &tauri::AppHandle) -> Self {
        let dir = app
            .path()
            .app_data_dir()
            .unwrap_or_else(|_| PathBuf::from("."));
        let _ = fs::create_dir_all(&dir);
        let session_file = dir.join("netease.session");
        let device = Device::load_or_create(&dir.join("netease.device"));
        let cookie = fs::read_to_string(&session_file)
            .map(|text| text.trim().to_string())
            .unwrap_or_default();

        let client = Client::builder()
            .user_agent(UA)
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            client,
            cookie: Mutex::new(cookie),
            session_file,
            device,
        }
    }

    fn cookie(&self) -> String {
        self.cookie.lock().map(|c| c.clone()).unwrap_or_default()
    }

    /// 写入登录态并持久化到磁盘
    fn set_cookie(&self, cookie: String) {
        if let Ok(mut guard) = self.cookie.lock() {
            *guard = cookie.clone();
        }
        let _ = fs::write(&self.session_file, cookie);
    }

    fn clear_cookie(&self) {
        if let Ok(mut guard) = self.cookie.lock() {
            guard.clear();
        }
        let _ = fs::remove_file(&self.session_file);
    }

    /// 发起一次表单 POST，返回解析后的 JSON
    async fn post(&self, path: &str, params: &BTreeMap<String, String>) -> Result<Value, String> {
        let url = format!("{ORIGIN}{path}");
        let mut request = self
            .client
            .post(&url)
            .header("Referer", "https://music.163.com/")
            .header("Origin", ORIGIN)
            .form(params);

        let cookie = self.cookie();
        if !cookie.is_empty() {
            request = request.header("Cookie", cookie);
        }

        let response = request.send().await.map_err(|e| e.to_string())?;
        let text = response.text().await.map_err(|e| e.to_string())?;
        serde_json::from_str::<Value>(&text)
            .map_err(|_| format!("接口返回非 JSON：{}", text.chars().take(120).collect::<String>()))
    }

    /// 走 eapi 加密通道（PC 客户端协议）
    ///
    /// 注意：摘要里的路径用 `/api/...`，实际请求发到 `/eapi/...`——
    /// 这是客户端 `getApiDomain` 改写 URL 后仍保留原始路径的结果，
    /// 换成 `/eapi/...` 做摘要会被服务端判成「接口未找到」。
    async fn eapi(
        &self,
        api_path: &str,
        params: &BTreeMap<String, String>,
    ) -> Result<Value, String> {
        let path = if api_path.starts_with("/api/") {
            api_path.to_string()
        } else {
            format!("/api{api_path}")
        };
        let eapi_path = format!("/eapi/{}", &path[5..]);

        let mut map = serde_json::Map::new();
        for (key, value) in params {
            map.insert(key.clone(), Value::String(value.clone()));
        }
        let body_json =
            serde_json::to_string(&Value::Object(map)).map_err(|e| e.to_string())?;

        let digest = md5_hex(&format!("nobody{path}use{body_json}md5forencrypt"));
        let plain = format!("{path}{EAPI_SEP}{body_json}{EAPI_SEP}{digest}");
        let encoded = hex_upper(&aes_ecb_encrypt(plain.as_bytes()));

        let header = format!(
            "{{\"os\":\"pc\",\"appver\":\"{APP_VER}\",\"deviceId\":\"{}\",\"requestId\":0,\"osver\":\"{OS_VER}\",\"clientSign\":\"{}\"}}",
            self.device.device_id, self.device.client_sign
        );

        let form = vec![
            ("params".to_string(), encoded),
            ("header".to_string(), header),
        ];

        let url = format!("{EAPI_HOST}{eapi_path}");
        let mut request = self
            .client
            .post(&url)
            .header("Referer", "https://music.163.com/")
            .header("Origin", "https://music.163.com")
            .form(&form);

        let cookie = self.cookie();
        if !cookie.is_empty() {
            request = request.header("Cookie", cookie);
        }

        let response = request.send().await.map_err(|e| e.to_string())?;
        let text = response.text().await.map_err(|e| e.to_string())?;
        let trimmed = text.trim();

        if trimmed.starts_with('{') || trimmed.starts_with('[') {
            return serde_json::from_str(trimmed).map_err(|e| e.to_string());
        }

        // 部分接口返回 base64(AES-128-ECB) 密文，需要解密后再解析
        let raw = base64::engine::general_purpose::STANDARD
            .decode(trimmed)
            .map_err(|e| e.to_string())?;
        let plain_bytes = aes_ecb_decrypt(&raw).ok_or("eapi 响应解密失败")?;
        let decoded = String::from_utf8_lossy(&plain_bytes)
            .trim_end_matches('\u{0}')
            .to_string();
        serde_json::from_str(&decoded).map_err(|e| format!("{e}: {decoded}"))
    }

    /// 登录类响应里带 cookie 字段时，解析出 MUSIC_U / __csrf 并落盘
    fn apply_login_cookie(&self, data: &Value) {
        if let Some(raw) = data.get("cookie").and_then(Value::as_str) {
            let music_u = cookie_value(raw, "MUSIC_U").unwrap_or_default();
            let csrf = cookie_value(raw, "__csrf").unwrap_or_default();
            let mut cookie = String::new();
            if !music_u.is_empty() {
                cookie.push_str(&format!("MUSIC_U={music_u}; "));
            }
            if !csrf.is_empty() {
                cookie.push_str(&format!("__csrf={csrf}; "));
            }
            cookie.push_str("os=pc; appver=3.1.44.205670");
            self.set_cookie(cookie);
        }
    }
}

/// 把前端传来的 JSON 对象转成表单参数（数字/布尔一律转字符串）
fn to_params(data: Option<Value>) -> BTreeMap<String, String> {
    let mut params = BTreeMap::new();
    if let Some(Value::Object(map)) = data {
        for (key, value) in map {
            let text = match value {
                Value::String(s) => s,
                Value::Number(n) => n.to_string(),
                Value::Bool(b) => b.to_string(),
                Value::Null => continue,
                other => other.to_string(),
            };
            params.insert(key, text);
        }
    }
    params
}

fn cookie_value(cookie: &str, name: &str) -> Option<String> {
    cookie.split(';').find_map(|part| {
        let part = part.trim();
        let (key, value) = part.split_once('=')?;
        (key.trim() == name).then(|| value.trim().to_string())
    })
}

/// 通用接口调用：`path` 形如 `/api/cloudsearch/pc`
#[tauri::command]
pub async fn netease_request(
    state: State<'_, NeteaseState>,
    path: String,
    data: Option<Value>,
) -> Result<Value, String> {
    if !path.starts_with("/api/") {
        return Err(format!("不支持的接口路径：{path}"));
    }
    state.post(&path, &to_params(data)).await
}

/// 扫码登录第一步：拿到 unikey（二维码内容里携带的 key）
#[tauri::command]
pub async fn netease_qr_begin(state: State<'_, NeteaseState>) -> Result<Value, String> {
    let mut params = BTreeMap::new();
    params.insert("type".into(), "1".into());
    state.eapi("/api/login/qrcode/unikey", &params).await
}

/// 扫码登录第二步：轮询扫码状态
/// 800 已过期 / 801 待扫码 / 802 待确认 / 803 成功（响应里带 cookie）
#[tauri::command]
pub async fn netease_qr_check(
    state: State<'_, NeteaseState>,
    key: String,
) -> Result<Value, String> {
    let mut params = BTreeMap::new();
    params.insert("key".into(), key);
    params.insert("type".into(), "1".into());

    let data = state.eapi("/api/login/qrcode/client/login", &params).await?;

    if data.get("code").and_then(Value::as_i64) == Some(803) {
        state.apply_login_cookie(&data);
    }

    Ok(data)
}

/// 账号信息：未登录时 profile 为 null
#[tauri::command]
pub async fn netease_account(state: State<'_, NeteaseState>) -> Result<Value, String> {
    state
        .post("/api/nuser/account/get", &BTreeMap::new())
        .await
}

/// 会话摘要：给前端判断“是否已登录”
#[tauri::command]
pub fn netease_session(state: State<'_, NeteaseState>) -> Result<Value, String> {
    let cookie = state.cookie();
    let music_u = cookie_value(&cookie, "MUSIC_U");
    Ok(json!({
        "loggedIn": music_u.is_some(),
        "musicU": music_u.unwrap_or_default()
    }))
}

/// 退出登录：通知服务端失效并清掉本地 Cookie
#[tauri::command]
pub async fn netease_logout(state: State<'_, NeteaseState>) -> Result<Value, String> {
    let result = state
        .post("/api/logout", &BTreeMap::new())
        .await
        .unwrap_or_else(|_| json!({ "code": -1 }));
    state.clear_cookie();
    Ok(result)
}


/// 发送短信验证码（eapi 通道）
#[tauri::command]
pub async fn netease_sms_send(
    state: State<'_, NeteaseState>,
    phone: String,
    ctcode: Option<String>,
) -> Result<Value, String> {
    let mut params = BTreeMap::new();
    params.insert("cellphone".into(), phone);
    params.insert("ctcode".into(), ctcode.unwrap_or_else(|| "86".into()));
    state.eapi("/api/sms/captcha/sent", &params).await
}

/// 手机号 + 短信验证码登录（eapi 通道）
#[tauri::command]
pub async fn netease_login_phone(
    state: State<'_, NeteaseState>,
    phone: String,
    captcha: String,
    countrycode: Option<String>,
) -> Result<Value, String> {
    let mut params = BTreeMap::new();
    params.insert("phone".into(), phone);
    params.insert("captcha".into(), captcha);
    params.insert(
        "countrycode".into(),
        countrycode.unwrap_or_else(|| "86".into()),
    );
    params.insert("rememberLogin".into(), "true".into());

    let data = state.eapi("/api/login/cellphone", &params).await?;
    if data.get("code").and_then(Value::as_i64) == Some(200) {
        state.apply_login_cookie(&data);
    }
    Ok(data)
}
