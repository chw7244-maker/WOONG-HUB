'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSun, ChevronDown, Droplets, MapPin, Moon, RefreshCw, Snowflake, Sun, Wind, X } from 'lucide-react';
import Dialog from './dialog';
import { weatherRegions } from '@/lib/weather-cities';
import { forecastPrecipitation, forecastUrl, parseForecast, type Forecast, type Precipitation } from '@/lib/weather';

export function WeatherCitySelect({ id, city, onChange }: {
  id: string; city: string; onChange: (city: string) => void;
}) {
  return <select id={id} value={city} onChange={event => onChange(event.target.value)}>
    {weatherRegions.map(region => <optgroup key={region.label} label={region.label}>
      {Object.entries(region.cities).map(([value, { label }]) =>
        <option key={value} value={value}>{label}</option>,
      )}
    </optgroup>)}
  </select>;
}

function condition(code: number | null, night = false) {
  switch (code) {
    case 0: return { Icon: night ? Moon : Sun, label: '맑음' };
    case 1:
    case 2: return { Icon: night ? CloudMoon : CloudSun, label: '구름 조금' };
    case 3: return { Icon: Cloud, label: '흐림' };
    case 45:
    case 48: return { Icon: CloudFog, label: '안개' };
    case 51:
    case 53:
    case 55:
    case 56:
    case 57: return { Icon: CloudDrizzle, label: '이슬비' };
    case 61:
    case 63:
    case 65:
    case 66:
    case 67: return { Icon: CloudRain, label: '비' };
    case 71:
    case 73:
    case 75:
    case 77: return { Icon: Snowflake, label: '눈' };
    case 80:
    case 81:
    case 82: return { Icon: CloudRain, label: '소나기' };
    case 85:
    case 86: return { Icon: Snowflake, label: '눈 소나기' };
    case 95:
    case 96:
    case 99: return { Icon: CloudLightning, label: '뇌우' };
    default: return { Icon: Cloud, label: '날씨 정보 없음' };
  }
}

const shortDate = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short',
});

const degrees = (value: number | null) => value === null ? '–' : `${Math.round(value)}°`;
const probability = (value: number | null) => value === null ? '–' : `${value}%`;
const dateLabel = (day: string) => shortDate.format(new Date(`${day}T00:00:00+09:00`));

function WeatherCondition({ code, night }: { code: number | null; night?: boolean }) {
  const { Icon, label } = condition(code, night);
  return <Icon size={21} role="img" aria-label={label}><title>{label}</title></Icon>;
}

function HourlyForecast({ forecast }: { forecast: WeatherForecast }) {
  return <div className="weather-hour-scroll" role="region" aria-label="시간별 기온과 강수 확률" tabIndex={0}>
    <ol className="weather-hours">
      {forecast.hours.map((hour, index) => {
        const day = hour.time.slice(0, 10);
        const time = hour.time.slice(11);
        const label = day === forecast.current.time.slice(0, 10) ? '오늘' : dateLabel(day);
        return <li key={hour.time}>
          <time dateTime={`${hour.time}+09:00`} aria-label={`${label} ${time}`}>
            {index === 0 ? '지금' : time === '00:00' ? '내일 00시' : `${time.slice(0, 2)}시`}
          </time>
          <WeatherCondition code={hour.code} night={hour.night}/>
          <strong>{degrees(hour.temperature)}</strong>
          {hour.rain === null && hour.rainAmount != null
            ? <span className="weather-probability" aria-label={`예상 강수량 ${hour.rainAmount}밀리미터`}>{hour.rainAmount} mm</span>
            : <span className="weather-probability" aria-label={`강수 확률 ${probability(hour.rain)}`}>{probability(hour.rain)}</span>}
        </li>;
      })}
    </ol>
  </div>;
}

function DailyForecast({ forecast }: { forecast: Forecast }) {
  const today = forecast.current.time.slice(0, 10);
  return <ol className="weather-days" aria-label="일별 최저·최고 기온과 강수 확률">
    {forecast.days.map(day => <li key={day.time}>
      <time dateTime={day.time}>{day.time === today ? '오늘' : dateLabel(day.time)}</time>
      <WeatherCondition code={day.code}/>
      <span className="weather-probability" aria-label={`강수 확률 ${probability(day.rain)}`}>{probability(day.rain)}</span>
      <span className="weather-range" aria-label={`최저 ${degrees(day.low)}, 최고 ${degrees(day.high)}`}>
        {degrees(day.low)} <strong>{degrees(day.high)}</strong>
      </span>
    </li>)}
  </ol>;
}

export type WeatherForecast = Omit<Forecast,'hours' | 'days'> & {
  hours: (Forecast['hours'][number] & { rainAmount?: number | null; wind?: number | null })[];
  days: (Forecast['days'][number] & { rainAmount?: number | null })[];
  source?: 'met-norway';
};
type RequestResult = { city: string; retry: number; forecast: WeatherForecast | null };
export type ForecastState = { settled: boolean; weather: WeatherForecast | null; retry: () => void };

export { condition as weatherCondition, degrees as weatherDegrees };

/** Loads one city's forecast; the home page shares a single request between the weather widget and the weekly board. */
export function useForecast(city: string, enabled = true): ForecastState {
  const [result, setResult] = useState<RequestResult>();
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let active = true;
    async function loadForecast() {
      try {
        const fallback = async () => {
          const response = await fetch(forecastUrl(city), { signal: controller.signal });
          if (!response.ok) throw new Error('예보 요청 실패');
          return parseForecast(await response.json());
        };
        const forecast = await fetch(`/api/weather?${new URLSearchParams({ city })}`, { signal: controller.signal })
          .then(response => {
            if (!response.ok) throw new Error('예보 요청 실패');
            return response.json() as Promise<WeatherForecast>;
          }).catch(fallback);
        if (active) setResult({ city, retry, forecast });
      } catch {
        if (active) setResult({ city, retry, forecast: null });
      } finally {
        clearTimeout(timeout);
      }
    }
    void loadForecast();
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [city, retry, enabled]);

  const settled = result?.city === city && result.retry === retry;
  return { settled, weather: settled ? result.forecast : null, retry: () => setRetry(value => value + 1) };
}

export default function WeatherCard({ city, onCityChange, compact = false, state }: {
  city: string; onCityChange: (city: string) => void; compact?: boolean; state?: ForecastState;
}) {
  const own = useForecast(city, !state);
  const { settled, weather, retry } = state ?? own;
  const [period, setPeriod] = useState<'hourly' | 'daily'>('hourly');
  const [open, setOpen] = useState(false);
  const today = weather?.days.find(day => day.time === weather.current.time.slice(0, 10));
  const { Icon, label } = condition(weather?.current.code ?? null, weather?.current.night);
  const hasForecast = period === 'hourly' ? weather?.hours.length : weather?.days.length;
  const wetHour = weather?.hours.find(hour => hour.time > weather.current.time && ((hour.rain ?? 0) >= 40 || (hour.rain === null && (hour.rainAmount ?? 0) >= 0.1)));
  const weatherSummary = !settled ? '날씨 확인 중' : !weather ? '날씨 다시 확인' : wetHour
    ? `${wetHour.time.slice(0, 10) === weather.current.time.slice(0, 10) ? '' : '내일 '}${wetHour.time.slice(11, 16)} 강수 ${wetHour.rain !== null ? probability(wetHour.rain) : `${wetHour.rainAmount} mm`}`
    : today?.rain != null ? `오늘 강수 ${probability(today.rain)}` : label;
  const cityLabel = weatherRegions.flatMap(region => Object.entries(region.cities)).find(([name]) => name === city)?.[1].label;

  const panel = <section className="panel weather-card" aria-label="날씨 상세">
    <div className="panel-heading">
      <h2>날씨</h2>
      <div className="weather-location">
        <label htmlFor="weather-city"><MapPin size={15} aria-hidden="true"/><span>날씨 지역</span></label>
        <WeatherCitySelect id="weather-city" city={city} onChange={onCityChange}/>
      </div>
    </div>
    {!settled ? <div className="weather-pending" role="status"><Cloud size={42}/><p>날씨를 불러오는 중</p></div>
      : !weather ? <div className="weather-pending" role="status">
        <Cloud size={38}/><p>날씨를 불러오지 못했어요</p>
        <button type="button" className="text-button blue weather-retry" onClick={retry}><RefreshCw size={13}/>다시 시도</button>
      </div>
      : <>
        <div className="weather-layout">
          <div className="weather-overview">
            <div className="weather-main">
              <div>
                <div className="temperature">{Math.round(weather.current.temperature)}<span>°</span></div>
                <p>{label}{weather.current.feelsLike !== null && <span>체감 {degrees(weather.current.feelsLike)}</span>}</p>
              </div>
              <Icon className="weather-symbol" size={68} strokeWidth={1.25} aria-hidden="true"/>
            </div>
            {today && <div className="weather-highlow">최고 {degrees(today.high)}<span>최저 {degrees(today.low)}</span></div>}
            <div className="weather-meta">
              {today?.rain != null && <span><Droplets size={14}/>오늘 강수 {probability(today.rain)}</span>}
              {weather.current.wind !== null && <span><Wind size={14}/>{weather.current.wind} km/h</span>}
            </div>
          </div>
          <div className="weather-forecast">
            <div className="weather-period" role="group" aria-label="예보 보기">
              <button type="button" aria-pressed={period === 'hourly'} onClick={() => setPeriod('hourly')}>시간별</button>
              <button type="button" aria-pressed={period === 'daily'} onClick={() => setPeriod('daily')}>일별</button>
            </div>
            {!hasForecast ? <p className="weather-empty">예보 데이터를 받지 못했어요.</p>
              : period === 'hourly' ? <HourlyForecast forecast={weather}/>
              : <DailyForecast forecast={weather}/>}
          </div>
        </div>
        <a className="weather-source" href={weather.source === 'met-norway' ? 'https://www.met.no/en' : 'https://open-meteo.com/'} target="_blank" rel="noreferrer">
          {weather.source === 'met-norway' ? 'MET Norway 예보' : 'Open-Meteo'} · {weather.current.time.slice(11, 16)} 기준 (KST)
        </a>
      </>}
  </section>;

  if (!compact) return panel;
  return <div className="home-weather">
    <button type="button" className="home-weather-trigger" aria-haspopup="dialog" aria-expanded={open} onClick={event => { event.currentTarget.focus({preventScroll:true}); setOpen(true); }} aria-label={`${cityLabel ?? '날씨'} ${weather ? degrees(weather.current.temperature)+' '+label : weatherSummary}, 예보 펼치기`}>
      {weather?.current.code === 0 && !weather.current.night
        ? <span className="home-weather-icon"><img src="/home/sun.svg" alt="" width={20} height={20}/></span>
        : <Icon className="home-weather-icon" size={30} strokeWidth={1.7} aria-hidden="true"/>}
      <span className="home-weather-reading">
        <span className="home-weather-meta" title={weather ? [cityLabel, label].filter(Boolean).join(' · ') : cityLabel}>
          {weather ? [cityLabel, label].filter(Boolean).join(' · ') : cityLabel ?? '날씨'}
        </span>
        <span className="home-weather-now">
          {weather ? <strong>{degrees(weather.current.temperature)}</strong> : <span>{weatherSummary}</span>}
        </span>
      </span>
    </button>
    {open && <HomeWeatherDialog city={city} onCityChange={onCityChange} state={{ settled, weather, retry }} onClose={() => setOpen(false)}/>}
  </div>;
}

const metrics = { temperature: '기온', rain: '강수', wind: '바람' } as const;
type Metric = keyof typeof metrics;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const hourText = (time: string) => Number(time.slice(11, 13)) + '시';

function HomeWeatherDialog({ city, onCityChange, state, onClose }: {
  city: string; onCityChange: (city: string) => void; state: ForecastState; onClose: () => void;
}) {
  const [choosingCity, setChoosingCity] = useState(false);
  const cityTrigger = useRef<HTMLButtonElement>(null);
  const cityLabel = weatherCitiesForPicker.find(item => item.id === city)?.label ?? city;
  function closeCities() {
    setChoosingCity(false);
    cityTrigger.current?.focus({preventScroll:true});
  }
  const [period, setPeriod] = useState<'hourly' | 'daily'>('hourly');
  const [metric, setMetric] = useState<Metric>('temperature');
  const { settled, weather, retry } = state;
  const [windResult, setWindResult] = useState<{ city: string; issued: string; values: Map<string, number> }>();
  const issued = weather?.current.time;
  const missingWind = !weather?.hours.some(hour => finite(hour.wind));
  const needWind = period === 'hourly' && metric === 'wind' && missingWind && Boolean(issued);
  const windValues = windResult?.city === city && windResult.issued === issued ? windResult.values : undefined;

  useEffect(() => {
    if (!needWind || !issued || windValues) return;
    const abort = new AbortController();
    const url = new URL(forecastUrl(city));
    url.searchParams.set('hourly', 'wind_speed_10m');
    fetch(url, { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]) })
      .then(async response => response.ok ? (await response.json()).hourly : null)
      .then(hourly => {
        if (abort.signal.aborted) return;
        const values = new Map<string, number>();
        if (Array.isArray(hourly?.time) && Array.isArray(hourly?.wind_speed_10m)) {
          hourly.time.forEach((time: unknown, index: number) => {
            const value: unknown = hourly.wind_speed_10m[index];
            if (typeof time === 'string' && finite(value)) values.set(time, value);
          });
        }
        setWindResult({ city, issued, values });
      })
      .catch(() => { if (!abort.signal.aborted) setWindResult({ city, issued, values: new Map() }); });
    return () => abort.abort();
  }, [city, issued, needWind, windValues]);

  const current = weather?.current;
  const today = weather?.days.find(day => day.time === current?.time.slice(0, 10));
  const { label } = condition(current?.code ?? null, current?.night);
  const remaining = weather?.hours.filter(hour => hour.time > weather.current.time && hour.time.slice(0, 10) === issued?.slice(0, 10)) ?? [];
  const last = remaining.slice(0, 8).map(hour => ({ time: hour.time, value: hour.temperature }))
    .filter((hour): hour is { time: string; value: number } => finite(hour.value)).at(-1);
  const nextRain = remaining.find(hour => {
    const rain = forecastPrecipitation(hour);
    return rain && rain.value >= (rain.unit === '%' ? 40 : .1);
  });
  const difference = last && current ? Math.round(last.value) - Math.round(current.temperature) : 0;
  const headline = nextRain ? hourText(nextRain.time) + '에 강수 가능성이 있어요'
    : last && difference ? hourText(last.time) + '에 ' + degrees(last.value) + '까지 ' + (difference < 0 ? '내려가요' : '올라가요')
    : label;

  return <Dialog title="날씨 예보" backdropClassName="home-popup-backdrop" className="home-popup home-weather-popup"
    onClose={choosingCity ? closeCities : onClose} viewportAware focusField={false} header={
      <div className="dialog-heading home-popup-heading">
        <button type="button" className="home-weather-city-trigger" ref={cityTrigger} aria-expanded={choosingCity}
          aria-label={cityLabel + ', 날씨 지역 선택'} onClick={() => choosingCity ? closeCities() : setChoosingCity(true)}>
          {cityLabel} <ChevronDown size={16}/>
        </button>
        <button className="home-popup-close" type="button" onClick={onClose} aria-label="창 닫기"><X size={22}/></button>
      </div>
    }>
    <div className="home-weather-content">
      {choosingCity ? <HomeWeatherCityPicker city={city} onCancel={closeCities} onApply={value => {
        if (value !== city) { setWindResult(undefined); onCityChange(value); }
        closeCities();
      }}/> : !settled ? <p className="home-popup-message" role="status">날씨를 불러오는 중</p>
        : !current || !weather ? <div className="home-popup-message" role="status">
          <p>날씨를 불러오지 못했어요</p>
          <button type="button" className="button secondary" onClick={() => { setWindResult(undefined); retry(); }}><RefreshCw size={15}/>다시 시도</button>
        </div> : <>
          <div className="home-weather-current">
            <div><small>현재</small><div><strong>{degrees(current.temperature)}</strong><span>{label}{finite(current.feelsLike) && ' · 체감 ' + degrees(current.feelsLike)}</span></div></div>
            <dl><dt>오늘 기온 범위</dt><dd><span>최고</span><strong>{degrees(today?.high ?? null)}</strong></dd>
              <dd><span>최저</span><strong>{degrees(today?.low ?? null)}</strong></dd></dl>
          </div>
          <p className="home-weather-headline">{headline}</p>
          <div className="home-weather-forecast-heading">
            <h3>{period === 'hourly' ? '시간별 예보' : '일별 예보'}</h3>
            <div className="home-popup-segments" aria-label="예보 보기" role="group">
              <button type="button" aria-pressed={period === 'hourly'} onClick={() => setPeriod('hourly')}>시간별</button>
              <button type="button" aria-pressed={period === 'daily'} onClick={() => setPeriod('daily')}>일별</button>
            </div>
          </div>
          {period === 'hourly' ? <>
            <div className="home-weather-metrics" role="group" aria-label="시간별 지표">
              {(Object.keys(metrics) as Metric[]).map(key => <button type="button" key={key} aria-label={metrics[key]}
                aria-pressed={metric === key} onClick={() => setMetric(key)}>{metrics[key]}</button>)}
            </div>
            <HomeHourlyGraph weather={weather} metric={metric} windValues={windValues} loading={needWind && !windValues}/>
          </> : weather.days.length ? <HomeWeatherDays forecast={weather}/> : <p className="home-popup-message">일별 예보를 받지 못했어요.</p>}
          <a className="home-weather-source" href={weather.source === 'met-norway' ? 'https://www.met.no/en' : 'https://open-meteo.com/'} target="_blank" rel="noreferrer">
            {weather.source === 'met-norway' ? 'MET Norway' : 'Open-Meteo'} · {current.time.slice(11, 16)} KST 기준
          </a>
        </>}
    </div>
  </Dialog>;
}

function HomeHourlyGraph({ weather, metric, windValues, loading }: {
  weather: WeatherForecast; metric: Metric; windValues?: Map<string, number>; loading: boolean;
}) {
  const { current } = weather;
  const future = weather.hours.filter(hour => hour.time > current.time);
  const sameDay = future.filter(hour => hour.time.slice(0, 10) === current.time.slice(0, 10));
  const window = (sameDay.length >= 4 ? sameDay : future).slice(0, 8);
  const count = Math.min(4, window.length);
  const indices = Array.from({ length: count }, (_, index) => count === 1 ? 0 : Math.round(index * (window.length - 1) / (count - 1)));
  const currentHour = weather.hours.find(hour => hour.time.slice(0, 13) === current.time.slice(0, 13));
  const now = metric === 'temperature' ? current.temperature : current.wind;
  const timePoints = [{ time: '지금', sample: currentHour }, ...indices.map(index => {
    const sample = window[index];
    return { time: (sample.time.slice(0, 10) === current.time.slice(0, 10) ? '' : '내일 ') + hourText(sample.time), sample };
  })];
  if (metric === 'rain') {
    const precipitation = timePoints.map(point => ({ time: point.time, rain: forecastPrecipitation(point.sample) }));
    const units = (['%', 'mm'] as const).filter(unit => precipitation.some(point => point.rain?.unit === unit));
    if (!units.length) return <p className="home-popup-message" role="status">강수 정보 없음</p>;
    return <>{units.map(unit => <HomeForecastPlot key={unit}
      label={unit === '%' ? '강수 확률' : '예상 강수량'} unit={unit} showHeading
      points={precipitation.map(point => ({ time: point.time, value: point.rain?.unit === unit ? point.rain.value : undefined,
        missing: point.rain ? (point.rain.unit === '%' ? '강수 확률로 표시' : '예상 강수량으로 표시') : '강수 정보 없음' }))}/>)}</>;
  }
  const points = timePoints.map(({time,sample},index) => ({time, value: index === 0 ? now
    : metric === 'wind' ? sample?.wind ?? (sample && windValues?.get(sample.time)) : sample?.temperature}));
  if (!points.some(point => finite(point.value))) return <p className="home-popup-message" role="status">
    {loading ? '시간별 바람을 불러오는 중' : '이 지표를 받은 시간이 없어요.'}</p>;
  return <><HomeForecastPlot points={points} label={metrics[metric]} unit={metric === 'temperature' ? '°' : 'km/h'}/>
    {metric === 'wind' && points.slice(1).every(point => !finite(point.value)) && <p className="home-weather-graph-note" role="status">
      {loading ? '시간별 바람을 불러오는 중' : '시간별 바람을 받지 못해 현재 값만 표시해요.'}</p>}
  </>;
}

const rainNumber = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const rainText = (rain: Precipitation | undefined) => rain
  ? rainNumber.format(rain.value) + (rain.unit === '%' ? '%' : ' mm') : '강수 정보 없음';

function HomeForecastPlot({ points, label, unit, showHeading }: {
  points: { time: string; value?: number | null; missing?: string }[];
  label: string; unit: string; showHeading?: boolean;
}) {
  const area = useId();
  const available = points.flatMap(point => finite(point.value) ? [point.value] : []);
  const low = Math.min(...available), high = Math.max(...available);
  const step = (index: number) => points.length === 1 ? 50 : 4 + index * 92 / (points.length - 1);
  const plotted = points.map(({ value }, index) => finite(value) ? {
    x: step(index) * 4, y: high === low ? 63 : 100 - 66 * (value - low) / (high - low),
  } : null);
  const runs: Array<Array<{ x: number; y: number }>> = [];
  let run: Array<{ x: number; y: number }> = [];
  for (const point of [...plotted, null]) {
    if (point) run.push(point);
    else if (run.length) { runs.push(run); run = []; }
  }
  const text = (value: number | null | undefined) => !finite(value) ? '–' :
    (unit === 'mm' ? rainNumber.format(value) : Math.round(value)) + (unit === '°' || unit === '%' ? unit : ' ' + unit);
  return <div className="home-weather-graph" role="figure" aria-label={'시간별 ' + label}>
    {showHeading && <h4>{label} ({unit})</h4>}
    <div className="home-weather-graph-plot">
      <svg viewBox="0 0 400 112" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id={area} x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".24"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
        {runs.filter(group => group.length > 1).map(group => {
          const coordinates = group.map(point => point.x + ',' + point.y).join(' ');
          return <g key={group[0].x}><polygon points={group[0].x + ',112 ' + coordinates + ' ' + group.at(-1)?.x + ',112'} fill={'url(#' + area + ')'}/>
            <polyline points={coordinates} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" strokeWidth="2"/></g>;
        })}
      </svg>
      {points.map((point, index) => <div key={index} className="home-weather-graph-point"
        style={{ left: step(index) + '%', top: (plotted[index]?.y ?? 100) / 112 * 100 + '%' }}>
        <span className="home-popup-visually-hidden">{point.time} {!finite(point.value) && point.missing}</span>
        {(finite(point.value) || !point.missing || point.missing === '강수 정보 없음') &&
          <strong aria-hidden={!finite(point.value) && Boolean(point.missing)}>{text(point.value)}</strong>}
        {plotted[index] && <i aria-hidden="true"/>}
      </div>)}
    </div>
    <div className="home-weather-graph-times" aria-hidden="true">{points.map((point, index) =>
      <span key={index} style={{ left: step(index) + '%' }}>{point.time}</span>)}</div>
    {showHeading && points.some(point => point.missing === '강수 정보 없음') && <p className="home-weather-graph-note">– 강수 정보 없음</p>}
  </div>;
}

function HomeWeatherDays({ forecast }: { forecast: WeatherForecast }) {
  const today = forecast.current.time.slice(0, 10);
  return <table className="home-weather-days">
    <caption className="home-popup-visually-hidden">일별 예보</caption>
    <thead><tr><th scope="col">날짜</th><th scope="col">날씨</th><th scope="col">최고 / 최저</th><th scope="col">강수</th></tr></thead>
    <tbody>{forecast.days.map(day => {
      const rain = forecastPrecipitation(day);
      return <tr key={day.time} data-today={day.time === today}>
        <th scope="row"><time dateTime={day.time}>{day.time === today ? '오늘' : dateLabel(day.time)}</time></th>
        <td><WeatherCondition code={day.code}/></td>
        <td><strong>{degrees(day.high)}</strong><span> / {degrees(day.low)}</span></td>
        <td>{rainText(rain)}<span className="home-popup-visually-hidden">{rain?.unit === '%' ? ' 강수 확률' : rain ? ' 예상 강수량' : ''}</span></td>
      </tr>;
    })}</tbody>
  </table>;
}

const weatherCitiesForPicker = weatherRegions.flatMap(region => Object.entries(region.cities)
  .map(([id, {label}]) => ({ id, label, region: region.label })));

function HomeWeatherCityPicker({ city, onApply, onCancel }: {
  city: string; onApply: (city: string) => void; onCancel: () => void;
}) {
  const queryId = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(city);
  const matches = weatherCitiesForPicker.filter(item => (item.label + ' ' + item.region).includes(query.trim()));
  useEffect(() => { input.current?.focus({preventScroll:true}); }, []);

  function focusCity(index: number) {
    const choices = list.current?.querySelectorAll<HTMLButtonElement>('button');
    if (!choices?.length) return;
    choices[Math.min(choices.length - 1, Math.max(0, index))]?.focus();
  }

  return <section className="home-weather-city-picker" aria-label="날씨 지역 목록">
    <label htmlFor={queryId}>지역 검색</label>
    <input id={queryId} type="search" ref={input} value={query} onChange={event => setQuery(event.target.value)}
      placeholder="도시 또는 지역 이름" onKeyDown={event => {
        if ((event.key === 'ArrowDown' || event.key === 'Enter') && !event.nativeEvent.isComposing) {
          event.preventDefault(); focusCity(0);
        }
      }}/>
    <div className="home-weather-city-list" ref={list} role="group" aria-label="지역 검색 결과">
      {matches.length ? matches.map((item,index) => <button key={item.id} type="button" aria-pressed={selected === item.id}
        data-current={item.id === city} onClick={() => setSelected(item.id)} onKeyDown={event => {
          if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
          event.preventDefault();
          focusCity(event.key === 'Home' ? 0 : event.key === 'End' ? matches.length - 1 : index + (event.key === 'ArrowDown' ? 1 : -1));
        }}>
          <strong>{item.label}</strong><small>{item.region}</small>{item.id === city && <span>현재 지역</span>}
        </button>) : <p role="status">검색한 지역이 없어요.</p>}
    </div>
    <div className="home-event-picker-actions">
      <button type="button" className="button secondary" onClick={onCancel}>취소</button>
      <button type="button" className="button primary" onClick={() => onApply(selected)}>지역 적용</button>
    </div>
  </section>;
}
