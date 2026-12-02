//! 网易云音乐接口代理（PC 客户端 eapi 通道）
//!
//! 依据《网易云音乐 PC 客户端 API 逆向分析文档》实现，前端不再经过隐藏的
//! WebView2 桥接窗口，也不把网页版接口当作主通道：
//!
//! - 业务请求统一走 eapi：`https://interface.music.163.com/eapi/<path>`，
//!   参数先做 MD5 摘要，再用 AES-128-ECB 加密成单个 `params` 表单字段；
//! - 每次请求都把客户端 header（`os` / `appver` / `deviceId` / `requestId` /
//!   `osver` / `clientSign`）序列化进加密体，与官方客户端一致，服务端据此
//!   校验设备指纹；
//! - `MUSIC_U` / `__csrf` 等登录 Cookie 持久化在应用数据目录，响应里的
//!   `Set-Cookie` 也会自动合并，重启应用后登录态仍然有效；
//! - eapi 通道不可用时退回文档 §5 的明文模式（`music.163.com/api/<path>`）。

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use aes::cipher::generic_array::GenericArray;
use aes::cipher::{BlockDecrypt, BlockEncrypt, KeyInit};
use aes::Aes128;
use base64::Engine as _;
use md5::{Digest, Md5};
use reqwest::Client;
use serde_json::{json, Value};
use tauri::{Manager, State};

/// 明文接口（文档 §5 的兜底通道）
const API_ORIGIN: &str = "https://music.163.com";
/// eapi 主域 + PC 端备用域（文档 §8）
const EAPI_HOSTS: [&str; 2] = [
    "https://interface.music.163.com",
    "https://interfacepc.music.163.com",
];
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

fn decode_hex(text: &str) -> Option<Vec<u8>> {
    if text.is_empty() || !text.len().is_multiple_of(2) {
        return None;
    }
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for chunk in bytes.chunks(2) {
        let high = (chunk[0] as char).to_digit(16)?;
        let low = (chunk[1] as char).to_digit(16)?;
        out.push((high * 16 + low) as u8);
    }
    Some(out)
}

fn pad_pkcs7(data: &[u8]) -> Vec<u8> {
    let pad = 16 - data.len() % 16;
    let mut out = data.to_vec();
    out.extend(std::iter::repeat_n(pad as u8, pad));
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
    if data.is_empty() || !data.len().is_multiple_of(16) {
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

/// 把 `/api/x` 规范成以 `/api/` 开头的路径；顺带兼容直接传完整 URL 的调用
fn normalize_path(api_path: &str) -> String {
    let trimmed = api_path.trim();
    let without_origin = trimmed
        .strip_prefix("http://")
        .or_else(|| trimmed.strip_prefix("https://"))
        .map(|rest| match rest.find('/') {
            Some(index) => &rest[index..],
            None => "/",
        })
        .unwrap_or(trimmed);
    if without_origin.starts_with('/') {
        without_origin.to_string()
    } else {
        format!("/{without_origin}")
    }
}

/// 解析响应：客户端 `deSerialData` 依次尝试 JSON / Base64(AES) / HEX(AES)
fn parse_response(text: &str) -> Result<Value, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("接口返回空响应".to_string());
    }
    if trimmed.starts_with('{') || trimmed.starts_with('[') {
        return serde_json::from_str(trimmed).map_err(|e| e.to_string());
    }

    let mut candidates: Vec<Vec<u8>> = Vec::new();
    if let Ok(raw) = base64::engine::general_purpose::STANDARD.decode(trimmed) {
        candidates.push(raw);
    }
    if let Some(raw) = decode_hex(trimmed) {
        candidates.push(raw);
    }

    for raw in candidates {
        let Some(plain) = aes_ecb_decrypt(&raw) else {
            continue;
        };
        if plain.starts_with(&[0x1f, 0x8b]) {
            // gzip 压缩的密文（文档未涉及，当前客户端默认不返回）
            continue;
        }
        if let Ok(value) = serde_json::from_slice::<Value>(&plain) {
            return Ok(value);
        }
        let text = String::from_utf8_lossy(&plain);
        if let Ok(value) = serde_json::from_str::<Value>(text.trim_end_matches('\u{0}').trim()) {
            return Ok(value);
        }
    }

    Err(format!(
        "接口返回无法解析：{}",
        trimmed.chars().take(120).collect::<String>()
    ))
}

/// 网易云会话状态：HTTP 客户端 + 登录 Cookie（MUSIC_U 等）+ 设备指纹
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

    /// Cookie 串 → 名值表（忽略 `Max-Age` 之类的属性）
    fn cookie_map(&self) -> BTreeMap<String, String> {
        let mut map = BTreeMap::new();
        for part in self.cookie().split(';') {
            let part = part.trim();
            if let Some((name, value)) = part.split_once('=') {
                let name = name.trim();
                if !name.is_empty() && !value.trim().is_empty() {
                    map.insert(name.to_string(), value.trim().to_string());
                }
            }
        }
        map
    }

    fn cookie_from_map(map: &BTreeMap<String, String>) -> String {
        map.iter()
            .map(|(name, value)| format!("{name}={value}"))
            .collect::<Vec<_>>()
            .join("; ")
    }

    /// 合并 Cookie 名值对；`os` / `appver` / `osver` 缺失时补上（文档 §7）
    fn merge_cookies(&self, pairs: Vec<(String, String)>) {
        if pairs.is_empty() {
            return;
        }
        let mut map = self.cookie_map();
        for (name, value) in pairs {
            map.insert(name, value);
        }
        self.fill_client_cookies(&mut map);
        self.set_cookie(Self::cookie_from_map(&map));
    }

    /// 补齐客户端标识 Cookie（文档 §7）；官方客户端会把 header 里的字段同步成 Cookie
    fn fill_client_cookies(&self, map: &mut BTreeMap<String, String>) {
        map.entry("os".into()).or_insert_with(|| "pc".into());
        map.entry("appver".into()).or_insert_with(|| APP_VER.into());
        map.entry("osver".into()).or_insert_with(|| OS_VER.into());
        map.entry("deviceId".into())
            .or_insert_with(|| self.device.device_id.clone());
    }

    /// 请求头里的 Cookie：登录态 + 客户端标识
    fn cookie_header(&self) -> String {
        let mut map = self.cookie_map();
        self.fill_client_cookies(&mut map);
        Self::cookie_from_map(&map)
    }

    /// 收集响应的 `Set-Cookie`（登录成功后服务端会下发 MUSIC_U）
    fn store_response_cookies(&self, response: &reqwest::Response) {
        let pairs = response
            .headers()
            .get_all("set-cookie")
            .iter()
            .filter_map(|value| value.to_str().ok())
            .filter_map(|cookie| cookie.split(';').next())
            .filter_map(|pair| pair.split_once('='))
            .map(|(name, value)| (name.trim().to_string(), value.trim().to_string()))
            .filter(|(name, value)| !name.is_empty() && !value.is_empty())
            .collect::<Vec<_>>();
        self.merge_cookies(pairs);
    }

    /// 文档 §6.1 的客户端 header：序列化后参与摘要与加密
    fn header_value(&self) -> Value {
        json!({
            "os": "pc",
            "appver": APP_VER,
            "deviceId": self.device.device_id,
            "requestId": 0,
            "osver": OS_VER,
            "clientSign": self.device.client_sign,
        })
    }

    /// 统一发送：附带 Cookie，收集 Set-Cookie，解析响应体
    async fn send(&self, request: reqwest::RequestBuilder) -> Result<Value, String> {
        let response = request
            .header("Cookie", self.cookie_header())
            .send()
            .await
            .map_err(|e| format!("网络请求失败：{e}"))?;
        self.store_response_cookies(&response);

        let status = response.status();
        let text = response.text().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            return Err(format!("接口返回 HTTP {status}"));
        }
        parse_response(&text)
    }

    /// 明文接口（兜底）：`POST https://music.163.com/api/<path>`
    async fn plain(&self, path: &str, params: &BTreeMap<String, String>) -> Result<Value, String> {
        let url = format!("{API_ORIGIN}{path}");
        let request = self
            .client
            .post(&url)
            .header("Referer", "https://music.163.com/")
            .header("Origin", API_ORIGIN)
            .form(params);
        self.send(request).await
    }

    /// eapi 加密接口：`POST https://interface.music.163.com/eapi/<path>`
    ///
    /// 摘要里的路径保留 `/api/...`——这是客户端 `getApiDomain` 改写 URL 后
    /// 仍用原始路径计算的结果；换成 `/eapi/...` 做摘要会被服务端判成「接口未找到」。
    async fn eapi(
        &self,
        api_path: &str,
        params: &BTreeMap<String, String>,
    ) -> Result<Value, String> {
        let path = normalize_path(api_path);
        if !path.starts_with("/api/") {
            return Err(format!("不支持的接口路径：{api_path}"));
        }
        let endpoint = format!("/eapi/{}", &path[5..]);

        let mut payload = serde_json::Map::new();
        for (key, value) in params {
            payload.insert(key.clone(), Value::String(value.clone()));
        }
        payload.insert("header".to_string(), self.header_value());
        let body_json =
            serde_json::to_string(&Value::Object(payload)).map_err(|e| e.to_string())?;

        let digest = md5_hex(&format!("nobody{path}use{body_json}md5forencrypt"));
        let plain = format!("{path}{EAPI_SEP}{body_json}{EAPI_SEP}{digest}");
        let encoded = hex_upper(&aes_ecb_encrypt(plain.as_bytes()));

        let mut last_error = String::from("eapi 通道不可用");
        for host in EAPI_HOSTS {
            let request = self
                .client
                .post(format!("{host}{endpoint}"))
                .header("Referer", "https://music.163.com/")
                .header("Origin", API_ORIGIN)
                .form(&vec![("params", encoded.clone())]);
            match self.send(request).await {
                Ok(value) => return Ok(value),
                Err(error) => last_error = error,
            }
        }
        Err(last_error)
    }

    /// 业务请求：优先 eapi（PC 客户端协议），失败时退回明文接口
    async fn request(
        &self,
        api_path: &str,
        params: &BTreeMap<String, String>,
    ) -> Result<Value, String> {
        match self.eapi(api_path, params).await {
            Ok(value) => Ok(value),
            Err(eapi_error) => match self.plain(&normalize_path(api_path), params).await {
                Ok(value) => Ok(value),
                Err(web_error) => Err(format!(
                    "eapi 通道失败（{eapi_error}），明文接口也失败（{web_error}）"
                )),
            },
        }
    }

    /// 登录类响应里带 cookie 字段时，解析出 MUSIC_U / __csrf 并落盘
    fn apply_login_cookie(&self, data: &Value) {
        if let Some(raw) = data.get("cookie").and_then(Value::as_str) {
            let mut pairs = Vec::new();
            for name in ["MUSIC_U", "__csrf"] {
                if let Some(value) = cookie_value(raw, name) {
                    pairs.push((name.to_string(), value));
                }
            }
            self.merge_cookies(pairs);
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
    let path = normalize_path(&path);
    if !path.starts_with("/api/") {
        return Err(format!("不支持的接口路径：{path}"));
    }
    state.request(&path, &to_params(data)).await
}

/// 扫码登录第一步：拿到 unikey（二维码内容里携带的 key）
///
/// `type = 3` 表示 PC 客户端扫码（官方客户端用的就是这个值）；
/// `type = 1` 是网页版，手机确认页会提示「网页端」。
#[tauri::command]
pub async fn netease_qr_begin(state: State<'_, NeteaseState>) -> Result<Value, String> {
    let mut params = BTreeMap::new();
    params.insert("type".into(), "3".into());
    state.request("/api/login/qrcode/unikey", &params).await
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
    params.insert("type".into(), "3".into());

    let data = state
        .request("/api/login/qrcode/client/login", &params)
        .await?;

    if data.get("code").and_then(Value::as_i64) == Some(803) {
        state.apply_login_cookie(&data);
    }

    Ok(data)
}

/// 账号信息：未登录时 profile 为 null
#[tauri::command]
pub async fn netease_account(state: State<'_, NeteaseState>) -> Result<Value, String> {
    state
        .request("/api/nuser/account/get", &BTreeMap::new())
        .await
}

/// 退出登录：通知服务端失效并清掉本地 Cookie
#[tauri::command]
pub async fn netease_logout(state: State<'_, NeteaseState>) -> Result<Value, String> {
    let result = state
        .request("/api/logout", &BTreeMap::new())
        .await
        .unwrap_or_else(|_| json!({ "code": -1 }));
    state.clear_cookie();
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn digest_matches_client_protocol() {
        let body = "{\"a\":\"1\"}";
        let digest = md5_hex(&format!("nobody/api/testuse{body}md5forencrypt"));
        assert_eq!(digest, "ce56e101c846d87a5ed9fb4acc22cb9e");
    }

    #[test]
    fn aes_ecb_matches_client_key() {
        let encrypted = aes_ecb_encrypt(b"hello-eapi");
        assert_eq!(hex_upper(&encrypted), "67268A4097D8999FD99A26EBB9D69C37");
        assert_eq!(
            String::from_utf8_lossy(&aes_ecb_decrypt(&encrypted).unwrap()),
            "hello-eapi"
        );
    }

    #[test]
    fn normalizes_api_path() {
        assert_eq!(
            normalize_path("https://interface.music.163.com/api/song/detail"),
            "/api/song/detail"
        );
        assert_eq!(normalize_path("api/song/detail"), "/api/song/detail");
    }
}
