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
use std::hash::{BuildHasher, Hasher};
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

#[cfg(windows)]
use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::ERROR_SUCCESS,
        System::Registry::{
            RegGetValueW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ,
        },
    },
};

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

/// 官方桌面客户端原生请求的 UA（cloudmusic.dll 里 `winhttp_request.cpp` 旁边的常量，
/// 与 CEF 版本 Chrome/91.0.4472.164 对应）。之前用的是裸 Chrome/120，缺了
/// `NeteaseMusicDesktop/` 这一截，属于「UA 与 os=pc 声明不一致」的风控扣分项。
/// 需要对照实验时可用 `PARTICLE_UA` 覆盖。
const UA_OFFICIAL: &str = "Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 Chrome/91.0.4472.164 NeteaseMusicDesktop/3.1.44.205670";

fn user_agent() -> String {
    std::env::var("PARTICLE_UA").unwrap_or_else(|_| UA_OFFICIAL.to_string())
}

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
        // `PARTICLE_DEVICE_RESET=1`：丢弃本地设备身份重新生成。
        // 设备号是风控的主键，如果同一台机器上反复出现「设备环境不稳定」，
        // 换一个新身份是最直接的排除手段（服务端没有历史记录，无法沿用旧的判定）。
        let reset = std::env::var("PARTICLE_DEVICE_RESET")
            .map(|value| !matches!(value.as_str(), "0" | "" | "false"))
            .unwrap_or(false);
        if !reset {
            if let Ok(text) = fs::read_to_string(path) {
                if let Ok(device) = serde_json::from_str::<Device>(&text) {
                    return device;
                }
            }
        }
        // 首次运行：deviceId 随机（官方也是随机 hex），clientSign 用本机真实指纹。
        // 官方 `os_win32.getADDeviceID()` 取的是 Windows 广告 ID；拿不到时退回
        // MachineGuid。纯随机 UUID 虽然能过请求，但风控侧「设备」维度前后不一致，
        // 长时间使用后更容易被判「设备不稳定」。
        let device = Device {
            device_id: random_hex_upper(),
            client_sign: machine_client_sign(),
        };
        if let Ok(text) = serde_json::to_string(&device) {
            let _ = fs::write(path, text);
        }
        device
    }
}

/// 系统级随机字节：优先 BCryptGenRandom（和官方同源的 CSPRNG），
/// 失败时退回「RandomState（OS 熵播种）+ 时间 + pid + 栈地址」的混合，
/// 保证不会像早期实现那样出现 `...03010000` 这种尾随零的固定形态。
fn random_bytes(len: usize) -> Vec<u8> {
    let mut buf = vec![0u8; len];
    #[cfg(windows)]
    {
        use windows::Win32::Security::Cryptography::{
            BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        };
        if status_ok(unsafe { BCryptGenRandom(None, &mut buf, BCRYPT_USE_SYSTEM_PREFERRED_RNG) }) {
            return buf;
        }
    }
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let pid = std::process::id() as u128;
    let stack = &nanos as *const u128 as usize;
    for chunk in 0..len.div_ceil(8) {
        let mut hasher = std::collections::hash_map::RandomState::new().build_hasher();
        hasher.write_u128(nanos);
        hasher.write_u128(pid);
        hasher.write_usize(stack);
        hasher.write_usize(chunk);
        let value = hasher.finish().to_le_bytes();
        for (index, slot) in buf.iter_mut().skip(chunk * 8).take(8).enumerate() {
            *slot = value[index];
        }
    }
    buf
}

#[cfg(windows)]
fn status_ok(status: windows::Win32::Foundation::NTSTATUS) -> bool {
    status.0 >= 0
}

fn random_hex_upper() -> String {
    random_bytes(16)
        .iter()
        .map(|b| format!("{b:02X}"))
        .collect()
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

/// Windows 宽字符转换（注册表 API 用）
#[cfg(windows)]
fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

/// 直接读宽字符注册表值，避免控制台编码把中文/大括号读坏（与安装器同款实现）。
#[cfg(windows)]
fn read_reg_string(root: HKEY, subkey: &str, name: &str) -> Option<String> {
    let subkey = wide(subkey);
    let value = wide(name);
    let mut size: u32 = 0;
    let status = unsafe {
        RegGetValueW(
            root,
            PCWSTR(subkey.as_ptr()),
            PCWSTR(value.as_ptr()),
            RRF_RT_REG_SZ,
            None,
            None,
            Some(&mut size),
        )
    };
    if status != ERROR_SUCCESS || size < 2 {
        return None;
    }
    let mut buffer = vec![0u16; (size as usize + 1) / 2];
    let status = unsafe {
        RegGetValueW(
            root,
            PCWSTR(subkey.as_ptr()),
            PCWSTR(value.as_ptr()),
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    if status != ERROR_SUCCESS {
        return None;
    }
    let len = buffer
        .iter()
        .position(|&code| code == 0)
        .unwrap_or(buffer.len());
    let text = String::from_utf16_lossy(&buffer[..len]);
    Some(
        text.trim()
            .trim_matches(|ch| ch == '{' || ch == '}')
            .to_string(),
    )
}

/// 规范化设备指纹：只保留 16 进制与连字符，统一大写（注册表里常带 `{}`）。
fn normalize_client_sign(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|ch| ch.is_ascii_hexdigit() || *ch == '-')
        .collect();
    let cleaned = cleaned.to_uppercase();
    if cleaned.is_empty() {
        random_uuid_upper()
    } else {
        cleaned
    }
}

/// 本机设备指纹：优先 Windows 广告 ID（官方 `os_win32.getADDeviceID()` 的来源），
/// 其次 MachineGuid，都没有才退回随机 UUID。
#[cfg(windows)]
fn machine_client_sign() -> String {
    const ADVERTISING_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\AdvertisingInfo";
    if let Some(id) = read_reg_string(HKEY_CURRENT_USER, ADVERTISING_KEY, "Id")
        .filter(|id| !id.is_empty() && id != "0")
    {
        return normalize_client_sign(&id);
    }
    const CRYPTOGRAPHY_KEY: &str = r"SOFTWARE\Microsoft\Cryptography";
    if let Some(guid) = read_reg_string(HKEY_LOCAL_MACHINE, CRYPTOGRAPHY_KEY, "MachineGuid")
        .filter(|guid| !guid.is_empty())
    {
        return normalize_client_sign(&guid);
    }
    random_uuid_upper()
}

#[cfg(not(windows))]
fn machine_client_sign() -> String {
    random_uuid_upper()
}

fn now_millis() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0)
}

/// 二维码内容：默认用官方默认分组的 legacy 链接（手机 App 原生识别），
/// 设置环境变量 `PARTICLE_QR_MODE=st` 可切到 st 授权页做对比排查。
fn scan_login_url(device_id: &str, unikey: &str, timestamp: u128) -> String {
    let mode = std::env::var("PARTICLE_QR_MODE").unwrap_or_else(|_| "legacy".to_string());
    if mode.eq_ignore_ascii_case("st") {
        qr_scan_login_url(device_id, unikey, timestamp)
    } else {
        format!("https://music.163.com/login?codekey={unikey}")
    }
}

/// 官方 3.x 的扫码链接：二维码内容不是 legacy 的 `music.163.com/login?codekey=`，
/// 而是 st 平台的授权页，chainId 里绑定了本机 deviceId 与登录时间，服务端据此
/// 把扫码的账号和这台「设备」关联起来。
fn qr_scan_login_url(device_id: &str, unikey: &str, timestamp: u128) -> String {
    format!(
        "https://st.music.163.com/st/platform/scanlogin?codekey={unikey}&chainId=v1_{}_pc_login_{timestamp}&hdw_device=pc&hdw_appid=pc&hitExp=1",
        device_id.trim()
    )
}

/// 匿名会话的 username：官方 `Mn(deviceId)` 的等价实现
///
/// ```js
/// e = XOR(deviceId, "3go8&$8*3*3h0k(2)2")
/// digest = MD5(e).base64().replace("+","-").replace("/","_")
/// username = base64(deviceId + " " + digest)
/// ```
fn anonymous_username(device_id: &str) -> String {
    const SALT: &str = "3go8&$8*3*3h0k(2)2";
    let salt = SALT.as_bytes();
    let xored: Vec<u8> = device_id
        .bytes()
        .enumerate()
        .map(|(index, byte)| byte ^ salt[index % salt.len()])
        .collect();
    let digest = base64::engine::general_purpose::STANDARD
        .encode(Md5::digest(&xored))
        .replace('+', "-")
        .replace('/', "_");
    base64::engine::general_purpose::STANDARD.encode(format!("{device_id} {digest}"))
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
            .user_agent(user_agent())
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
        // 这些标识必须与 eapi header 里的值完全一致，所以是覆盖而不是「缺失才补」：
        // 服务端 / 旧 session 里残留的 deviceId、旧版本号会让 header 与 Cookie 对不上，
        // 正是「设备不稳定」的常见成因。
        map.insert("os".into(), "pc".into());
        map.insert("appver".into(), APP_VER.into());
        map.insert("osver".into(), OS_VER.into());
        map.insert("deviceId".into(), self.device.device_id.clone());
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

        let encoded = eapi_encode(&path, params, &self.header_value())?;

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
        // 按需求只走明文接口（/api/...）：eapi 加密通道不使用
        self.plain(&normalize_path(api_path), params).await
    }

    /// 确保存在匿名会话（`MUSIC_A`）
    ///
    /// 官方客户端启动后会先用设备号做一次 `/api/register/anonimous`，
    /// 服务端因此认识这台设备；缺少匿名会话时扫码授权会被判「设备环境不稳定」。
    async fn ensure_anonymous(&self) -> Result<(), String> {
        if self.cookie_map().contains_key("MUSIC_A") {
            return Ok(());
        }
        let mut params = BTreeMap::new();
        params.insert(
            "username".to_string(),
            anonymous_username(&self.device.device_id),
        );
        params.insert("nonce".to_string(), random_uuid_upper());
        let data = self.plain("/api/register/anonimous", &params).await?;
        eprintln!(
            "[netease] anon deviceId={} => {}",
            self.device.device_id,
            serde_json::to_string(&data).unwrap_or_default()
        );
        match data.get("code").and_then(Value::as_i64) {
            Some(200) => Ok(()),
            _ => Err(format!("匿名登录失败：{data}")),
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

/// 按客户端协议拼 eapi 参数并加密。
///
/// `header` 在密文里必须是 **JSON 字符串**：客户端源码是
/// `Object.assign(e, { header: JSON.stringify(n) })`，`formatParamKey` 再对整包做
/// `JSON.stringify`，服务端最终收到的是被转义过一层字符串。直接塞对象
/// （`"header":{...}`）能过 unikey 这类弱校验接口，但风控更严的接口会认为
/// 报文不是官方客户端发的。
fn eapi_encode(
    path: &str,
    params: &BTreeMap<String, String>,
    header: &Value,
) -> Result<String, String> {
    let mut payload = serde_json::Map::new();
    for (key, value) in params {
        payload.insert(key.clone(), Value::String(value.clone()));
    }
    let header_text = serde_json::to_string(header).map_err(|e| e.to_string())?;
    payload.insert("header".to_string(), Value::String(header_text));

    let body_json = serde_json::to_string(&Value::Object(payload)).map_err(|e| e.to_string())?;
    let digest = md5_hex(&format!("nobody{path}use{body_json}md5forencrypt"));
    let plain = format!("{path}{EAPI_SEP}{body_json}{EAPI_SEP}{digest}");
    Ok(hex_upper(&aes_ecb_encrypt(plain.as_bytes())))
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

/// 登录类接口优先走 eapi：官方客户端就是加密通道发的，明文通道会被风控当成网页端
async fn login_call(
    state: &NeteaseState,
    api_path: &str,
    params: &BTreeMap<String, String>,
) -> Result<Value, String> {
    match state.eapi(api_path, params).await {
        Ok(value) => Ok(value),
        Err(error) => {
            eprintln!("[netease] eapi 失败，回退明文通道：{error}");
            state.request(api_path, params).await
        }
    }
}

/// 扫码登录第一步：拿到 unikey（二维码内容里携带的 key）
///
/// `type = 3` 表示 PC 客户端扫码（官方客户端用的就是这个值）；
/// `type = 1` 是网页版，手机确认页会提示「网页端」。
#[tauri::command]
pub async fn netease_qr_begin(state: State<'_, NeteaseState>) -> Result<Value, String> {
    // 先建立匿名会话：服务端据此确认「这台设备」存在，扫码授权才不会被判设备异常
    if let Err(error) = state.ensure_anonymous().await {
        eprintln!("[netease] 匿名会话建立失败：{error}");
    }
    let mut params = BTreeMap::new();
    params.insert("type".into(), "3".into());
    let mut data = login_call(&state, "/api/login/qrcode/unikey", &params).await?;
    let unikey = data
        .get("unikey")
        .and_then(Value::as_str)
        .map(str::to_string);
    if let (Some(unikey), Some(object)) = (unikey, data.as_object_mut()) {
        let url = scan_login_url(&state.device.device_id, &unikey, now_millis());
        eprintln!(
            "[netease] qr begin deviceId={} url={url}",
            state.device.device_id
        );
        object.insert("qrcodeUrl".into(), Value::String(url));
    }
    Ok(data)
}

/// 扫码登录第二步：轮询扫码状态
/// 800 已过期 / 801 待扫码 / 802 待确认 / 803 成功（响应里带 cookie）
#[tauri::command]
pub async fn netease_qr_check(
    state: State<'_, NeteaseState>,
    key: String,
    secure_captcha: Option<String>,
) -> Result<Value, String> {
    let mut params = BTreeMap::new();
    params.insert("key".into(), key.clone());
    params.insert("type".into(), "3".into());
    // 8821 表示这次登录需要人机验证，页面拿到的 secureCaptcha 要原样回传
    params.insert("secureCaptcha".into(), secure_captcha.unwrap_or_default());

    let data = login_call(&state, "/api/login/qrcode/client/login", &params).await?;
    // dev 排查用：把每一次轮询的原始结果打到终端（webview 的 console 看不到）
    eprintln!(
        "[netease] qr check key={} => {}",
        key,
        serde_json::to_string(&data).unwrap_or_default()
    );

    if data.get("code").and_then(Value::as_i64) == Some(803) {
        state.apply_login_cookie(&data);
    }

    Ok(data)
}

/// 账号信息：未登录时 profile 为 null
#[tauri::command]
pub async fn netease_account(state: State<'_, NeteaseState>) -> Result<Value, String> {
    // 未登录时也保证匿名会话存在（官方客户端启动即注册），后续接口会带上 MUSIC_A
    if let Err(error) = state.ensure_anonymous().await {
        eprintln!("[netease] 匿名会话建立失败：{error}");
    }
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

    #[test]
    fn eapi_header_is_encoded_as_json_string() {
        let header = serde_json::json!({
            "os": "pc",
            "appver": APP_VER,
            "deviceId": "0123456789ABCDEF",
            "requestId": 0,
        });
        let encoded = eapi_encode("/api/login/qrcode/unikey", &BTreeMap::new(), &header).unwrap();
        let plain = aes_ecb_decrypt(&decode_hex(&encoded).unwrap()).unwrap();
        let text = String::from_utf8(plain).unwrap();
        let parts: Vec<&str> = text.split(EAPI_SEP).collect();
        assert_eq!(parts.len(), 3, "报文应是 path / body / digest 三段");
        assert_eq!(parts[0], "/api/login/qrcode/unikey");
        assert_eq!(parts[2].len(), 32);

        let body: serde_json::Value = serde_json::from_str(parts[1]).unwrap();
        assert_eq!(
            body["header"],
            serde_json::Value::String(serde_json::to_string(&header).unwrap())
        );
    }

    #[cfg(windows)]
    #[test]
    fn device_sign_is_stable() {
        let first = machine_client_sign();
        let second = machine_client_sign();
        assert!(!first.is_empty());
        assert_eq!(first, second, "同一台机器两次读取的 clientSign 必须一致");
    }

    #[test]
    fn device_id_has_full_entropy() {
        let first = random_hex_upper();
        let second = random_hex_upper();
        assert_eq!(first.len(), 32, "deviceId 必须是 32 位 hex");
        assert_ne!(first, second, "连续两次生成不能相同");
        // 旧实现由纳秒低位推导，固定以 0000 结尾，服务端很容易识别成伪造设备
        assert_ne!(&first[28..], "0000", "末尾不能是固定零字节");
        assert_ne!(&second[28..], "0000", "末尾不能是固定零字节");
    }

    #[test]
    fn anonymous_username_matches_client_algorithm() {
        // 期望值由客户端算法（XOR → MD5 → Base64 → 拼 deviceId）独立算出
        assert_eq!(
            anonymous_username("BB3E7B3F7A7546FDAEDE19CD14F94D2B"),
            "QkIzRTdCM0Y3QTc1NDZGREFFREUxOUNEMTRGOTREMkIgcFltbUNnQVZkMnhLcVlnMXZPSUFkUT09"
        );
    }

    #[test]
    fn qr_scan_url_carries_device_chain() {
        let url = qr_scan_login_url("0123456789ABCDEF", "ABC123", 1_700_000_000_000);
        assert!(url.starts_with("https://st.music.163.com/st/platform/scanlogin?"));
        assert!(url.contains("codekey=ABC123"));
        assert!(url.contains("chainId=v1_0123456789ABCDEF_pc_login_1700000000000"));
        assert!(url.contains("hdw_device=pc"));
    }
}
