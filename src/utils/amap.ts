/**
 * 高德地图 Web 服务（REST）封装。
 *
 * 这里刻意不走 @amap/amap-jsapi-loader：
 * 1. 定位只要 IP 库（/v3/ip），不需要加载 200KB+ 的 JSAPI；有系统定位时再用逆地理编码（/v3/geocode/regeo）精修；
 * 2. REST 接口带 `Access-Control-Allow-Origin: *`，WebView2 里直接 fetch 即可，不需要 devserver 代理；
 * 3. 返回结构简单，统一在这里转成组件友好的类型，组件里只关心「天气种类 + 文案」。
 */

/** 高德控制台的 Web 服务 key（与旧版 amap.ts 保持一致） */
export const AMAP_KEY = '4f0b8c0cd30fd313a46a6c2b211ef4f6'

const REST_BASE = 'https://restapi.amap.com'

/** 天气特效种类：把高德各种天气文案归并成 7 种可渲染的形态 */
export type WeatherKind = 'clear' | 'cloudy' | 'overcast' | 'rain' | 'thunder' | 'snow' | 'haze'

/** 定位结果 */
export interface AreaInfo {
  /** 行政区编码，天气接口按它查 */
  adcode: string
  /** 城市名，例如「长沙市」 */
  city: string
  /** 省份名，例如「湖南省」 */
  province: string
  /** 数据来源：system=系统定位 + 逆地理编码，ip=IP 定位 */
  source: 'system' | 'ip'
}

/** 实况天气 */
export interface LiveWeather {
  city: string
  province: string
  /** 高德原始文案，例如「多云」「雷阵雨」 */
  text: string
  /** 归并后的特效种类 */
  kind: WeatherKind
  /** 摄氏温度，已经是数字 */
  temperature: number
  humidity: number
  windDirection: string
  windPower: string
  /** 数据发布时间 */
  reportTime: string
}

/** 高德接口统一信封（status=1 表示成功） */
interface AMapEnvelope {
  status: string
  info: string
  infocode: string
}

/** /v3/ip 返回 */
interface IPResponse extends AMapEnvelope {
  province?: string
  city?: string
  adcode?: string
}

/** /v3/geocode/regeo 返回 */
interface RegeoResponse extends AMapEnvelope {
  regeocode?: {
    addressComponent?: { adcode?: string; city?: string; province?: string }
  }
}

/** /v3/weather/weatherInfo 里的单条实况 */
interface LiveItem {
  city: string
  province: string
  weather: string
  temperature: string
  humidity: string
  winddirection: string
  windpower: string
  reporttime: string
}

/** /v3/weather/weatherInfo 返回 */
interface LiveResponse extends AMapEnvelope {
  lives?: LiveItem[]
}

/** 带查询串的 REST 请求，统一处理 status / infocode 错误 */
const request = async <T extends AMapEnvelope>(
  path: string,
  params: Record<string, string | number>
): Promise<T> => {
  const query = new URLSearchParams({ key: AMAP_KEY })
  Object.entries(params).forEach(([k, v]) => query.set(k, String(v)))
  const res = await fetch(`${REST_BASE}${path}?${query.toString()}`)
  if (!res.ok) throw new Error(`高德接口 HTTP ${res.status}`)
  const data = (await res.json()) as T
  if (String(data.status) !== '1') {
    throw new Error(data.info && data.info !== 'OK' ? data.info : '高德接口返回异常')
  }
  return data
}

/** 天气文案 → 特效种类（高德文案带「转」「间」等组合词，按关键字判断） */
export const weatherToKind = (text: string): WeatherKind => {
  const t = (text || '').trim()
  if (/雷/.test(t)) return 'thunder'
  if (/雪|冰粒|冻雨/.test(t)) return 'snow'
  if (/雨/.test(t)) return 'rain'
  if (/雾|霾|沙尘|浮尘|扬沙|尘/.test(t)) return 'haze'
  if (/阴/.test(t)) return 'overcast'
  if (/云/.test(t)) return 'cloudy'
  if (/晴/.test(t)) return 'clear'
  return 'cloudy'
}

/** IP 定位（无需权限，可能受代理/VPN 影响） */
export const locateByIp = async (): Promise<AreaInfo> => {
  const data = await request<IPResponse>('/v3/ip', {})
  const adcode = String(data.adcode || '').trim()
  if (!adcode) throw new Error('IP 定位失败')
  return {
    adcode,
    city: String(data.city || data.province || '').trim(),
    province: String(data.province || '').trim(),
    source: 'ip'
  }
}

/** 逆地理编码：把经纬度换成 adcode（配合系统定位用） */
export const locateByCoords = async (longitude: number, latitude: number): Promise<AreaInfo> => {
  const data = await request<RegeoResponse>('/v3/geocode/regeo', {
    location: `${longitude.toFixed(6)},${latitude.toFixed(6)}`,
    extensions: 'base'
  })
  const comp = data.regeocode?.addressComponent
  const adcode = String(comp?.adcode || '').trim()
  if (!adcode) throw new Error('逆地理编码失败')
  return {
    adcode,
    city: String(comp?.city || comp?.province || '').trim(),
    province: String(comp?.province || '').trim(),
    source: 'system'
  }
}

/** 实况天气 */
export const fetchLiveWeather = async (adcode: string): Promise<LiveWeather> => {
  const data = await request<LiveResponse>('/v3/weather/weatherInfo', {
    city: adcode,
    extensions: 'base'
  })
  const live = data.lives?.[0]
  if (!live) throw new Error('没有拿到实况天气')
  const temperature = Number.parseFloat(live.temperature)
  return {
    city: live.city,
    province: live.province,
    text: live.weather,
    kind: weatherToKind(live.weather),
    temperature: Number.isFinite(temperature) ? temperature : 0,
    humidity: Number.parseInt(live.humidity, 10) || 0,
    windDirection: live.winddirection,
    windPower: live.windpower,
    reportTime: live.reporttime
  }
}

/**
 * Tauri 系统定位（Windows 的定位服务）。
 * 插件可能没授予权限或被系统关掉，任何一步失败都直接向上抛，由调用方回落到 IP 定位。
 */
const locateBySystem = async (): Promise<{ longitude: number; latitude: number }> => {
  const geo = await import('@tauri-apps/plugin-geolocation')
  const permission = await geo.checkPermissions()
  if (permission.location !== 'granted') {
    const asked = await geo.requestPermissions(['location'])
    if (asked.location !== 'granted') throw new Error('定位权限未授予')
  }
  const pos = await geo.getCurrentPosition({ enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 })
  return { longitude: pos.coords.longitude, latitude: pos.coords.latitude }
}

/**
 * 一次性拿到「当前地区 + 当前实况」。
 * 先试系统定位（更准），失败退回 IP 定位；只要有 adcode 就能查天气。
 */
export const resolveCurrentWeather = async (): Promise<{
  area: AreaInfo
  weather: LiveWeather
  degraded: boolean
}> => {
  let area: AreaInfo
  let degraded = false
  try {
    const coords = await locateBySystem()
    area = await locateByCoords(coords.longitude, coords.latitude)
  } catch {
    degraded = true
    area = await locateByIp()
  }
  const weather = await fetchLiveWeather(area.adcode)
  return { area, weather, degraded }
}
