//! 自定义背景（图片 / 视频）的本地文件支持。
//!
//! 这里只做三件事，全部围绕「直接引用磁盘上的原文件、不复制进程序目录」：
//! - `pick_media_file`：弹出系统文件选择框，返回绝对路径；
//! - `inspect_media`：校验文件是否存在、大小、并根据扩展名推断类型；
//! - `read_media_bytes`：把小图片读进内存，交给前端做背景亮度分析
//!   （画布采样需要同源数据，走 asset 协议会污染 canvas）。

use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

use serde::Serialize;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

/// Windows 下通过 PowerShell 弹出对话框时避免闪出黑框
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// 亮度分析只读小图，避免把几十兆的原图整体搬进内存
const MAX_ANALYZE_BYTES: u64 = 24 * 1024 * 1024;

const IMAGE_EXTENSIONS: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"];
const VIDEO_EXTENSIONS: &[&str] = &["mp4", "webm", "mov", "m4v", "ogv"];

#[derive(Serialize)]
pub(crate) struct MediaInfo {
    /// 文件是否存在（不存在时前端提示用户重新选择）
    exists: bool,
    /// 文件字节数，0 表示读取失败
    size: u64,
    /// 扩展名推断出的类型：`image` / `video` / 空字符串
    kind: String,
    /// 小写扩展名（不含点）
    ext: String,
    /// 共用的扩展名白名单，前端据此显示提示
    image_extensions: Vec<String>,
    video_extensions: Vec<String>,
}

fn lowercase_extension(path: &Path) -> String {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .unwrap_or_default()
}

fn kind_of(ext: &str) -> &'static str {
    if IMAGE_EXTENSIONS.contains(&ext) {
        "image"
    } else if VIDEO_EXTENSIONS.contains(&ext) {
        "video"
    } else {
        ""
    }
}

/// 校验并读取媒体文件信息，前端在「应用」前调用一次。
#[tauri::command]
pub(crate) fn inspect_media(path: String) -> MediaInfo {
    let file = PathBuf::from(path.trim().trim_matches('"'));
    let ext = lowercase_extension(&file);
    let size = fs::metadata(&file).map(|meta| meta.len()).unwrap_or(0);
    MediaInfo {
        exists: file.is_file(),
        size,
        kind: kind_of(&ext).to_string(),
        ext,
        image_extensions: IMAGE_EXTENSIONS.iter().map(|item| item.to_string()).collect(),
        video_extensions: VIDEO_EXTENSIONS.iter().map(|item| item.to_string()).collect(),
    }
}

/// 读取图片字节用于亮度采样；视频不走这里（只做播放，不读全量）。
#[tauri::command]
pub(crate) fn read_media_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    let file = PathBuf::from(path.trim().trim_matches('"'));
    let meta = fs::metadata(&file).map_err(|error| format!("读取文件信息失败：{error}"))?;
    if !meta.is_file() {
        return Err("目标不是文件".into());
    }
    if meta.len() > MAX_ANALYZE_BYTES {
        return Err("文件过大，无法分析背景亮度".into());
    }
    let bytes = fs::read(&file).map_err(|error| format!("读取文件失败：{error}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// 弹出系统文件选择框；用户取消时返回 None。
#[tauri::command]
pub(crate) async fn pick_media_file(kind: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let filter = if kind == "video" {
            "视频文件 (*.mp4;*.webm;*.mov;*.m4v;*.ogv)|*.mp4;*.webm;*.mov;*.m4v;*.ogv|所有文件 (*.*)|*.*"
        } else {
            "图片文件 (*.jpg;*.jpeg;*.png;*.webp;*.gif;*.bmp;*.avif)|*.jpg;*.jpeg;*.png;*.webp;*.gif;*.bmp;*.avif|所有文件 (*.*)|*.*"
        };

        // 用一个 TopMost 的隐形窗体做 owner，避免对话框被主窗口盖住
        let script = format!(
            r#"
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.Opacity = 0
$null = $owner.Handle
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Title = '选择背景文件'
$dialog.Filter = '{filter}'
$dialog.CheckFileExists = $true
if ($dialog.ShowDialog($owner) -eq 'OK') {{ Write-Output $dialog.FileName }}
$owner.Dispose()
"#
        );

        let mut command = Command::new("powershell");
        command.args(["-NoProfile", "-NonInteractive", "-Command", &script]);
        #[cfg(windows)]
        command.creation_flags(CREATE_NO_WINDOW);

        command
            .output()
            .ok()
            .filter(|output| output.status.success())
            .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
            .filter(|value| !value.is_empty())
    })
    .await
    .ok()
    .flatten()
}
