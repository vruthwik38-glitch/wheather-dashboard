'use strict';

const API = {
	geocoding: 'https://geocoding-api.open-meteo.com/v1/search',
	forecast: 'https://api.open-meteo.com/v1/forecast',
	airQuality: 'https://air-quality-api.open-meteo.com/v1/air-quality'
};
const STORAGE = { place: 'skycast:last-place', history: 'skycast:recent-places', theme: 'skycast:theme', unit: 'skycast:unit' };
const WEATHER_VARS = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,uv_index';
const HOURLY_VARS = 'temperature_2m,precipitation_probability,weather_code,is_day';
const DAILY_VARS = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max';
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const elements = {
	form: $('#searchForm'), input: $('#citySearch'), suggestions: $('#suggestions'), locationButton: $('#locationButton'),
	themeToggle: $('#themeToggle'), refreshButton: $('#refreshButton'), status: $('#statusMessage'), city: $('#cityName'),
	locationMeta: $('#locationMeta'), currentTemp: $('#currentTemp'), condition: $('#currentCondition'), currentIcon: $('#currentIcon'),
	localDate: $('#localDate'), localTime: $('#localTime'), feelsLike: $('#feelsLike'), high: $('#highTemp'), low: $('#lowTemp'),
	humidity: $('#humidity'), humidityNote: $('#humidityNote'), wind: $('#windSpeed'), windDirection: $('#windDirection'), pressure: $('#pressure'),
	uv: $('#uvIndex'), uvNote: $('#uvNote'), sunrise: $('#sunrise'), sunset: $('#sunset'), sunProgress: $('#sunProgress'),
	sunMarker: $('#sunMarker'), daylight: $('#daylightLength'), airValue: $('#airValue'), airLabel: $('#airLabel'),
	airDescription: $('#airDescription'), airMeter: $('#airMeterFill'), airFootnote: $('.air-footnote'), chart: $('#temperatureChart'), chartWrap: $('#chartWrap'),
	chartTooltip: $('#chartTooltip'), hourly: $('#hourlyList'), weekly: $('#weeklyList'), recent: $('#recentList'),
	clearHistory: $('#clearHistory'), chartUnit: $('#chartUnit'), updated: $('#updatedLabel'), effects: $('#weatherEffects')
};
elements.headerLocation = $('#headerLocation');
elements.headerTemperature = $('#headerTemperature');
elements.localDateCompact = $('#localDateCompact');
elements.localTimeCompact = $('#localTimeCompact');
elements.heroCondition = $('#heroCondition');
elements.heroHumidity = $('#heroHumidity');
elements.heroWind = $('#heroWind');
elements.heroPressure = $('#heroPressure');

let currentPlace = null;
let weatherData = null;
let airData = null;
let unit = localStorage.getItem(STORAGE.unit) === 'f' ? 'f' : 'c';
let activeRequest = null;
let searchTimer = null;
let highlightedSuggestion = -1;
let suggestionResults = [];
let clockTimer = null;

function safeRead(key, fallback) {
	try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

function setStatus(message = '', isError = false, retry = false) {
	elements.status.replaceChildren();
	elements.status.hidden = !message;
	elements.status.classList.toggle('error', Boolean(isError));
	if (!message) return;
	const text = document.createElement('span');
	text.textContent = message;
	elements.status.append(text);
	if (retry) {
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'retry-button';
		button.textContent = 'Try again';
		button.addEventListener('click', refreshWeather, { once: true });
		elements.status.append(button);
	}
}

function setLoading(isLoading) {
	[elements.city, elements.currentTemp, elements.condition, elements.currentIcon, elements.humidity,
		elements.wind, elements.pressure, elements.uv].forEach(element => element.classList.toggle('loading', isLoading));
	elements.refreshButton.classList.toggle('is-refreshing', isLoading);
	elements.refreshButton.disabled = isLoading;
}

async function requestJson(url, signal) {
	const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
	if (!response.ok) throw new Error(response.status === 404 ? 'Weather service could not find that location.' : `Weather service responded with ${response.status}.`);
	const data = await response.json();
	if (data.error) throw new Error(data.reason || 'The weather service could not complete the request.');
	return data;
}

function queryUrl(base, params) {
	const url = new URL(base);
	Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
	return url;
}

async function geocodeCity(query, signal) {
	const data = await requestJson(queryUrl(API.geocoding, { name: query, count: 7, language: 'en', format: 'json' }), signal);
	return (data.results || []).map(result => ({
		name: result.name,
		country: result.country || '',
		countryCode: result.country_code || '',
		admin1: result.admin1 || '',
		latitude: result.latitude,
		longitude: result.longitude,
		timezone: result.timezone || 'auto',
		population: result.population || 0
	}));
}

function locationLabel(place) {
	return [place.name, place.admin1 && place.admin1 !== place.name ? place.admin1 : '', place.country].filter(Boolean).join(', ');
}

function setSuggestions(results) {
	suggestionResults = results;
	highlightedSuggestion = -1;
	elements.suggestions.replaceChildren();
	results.forEach((place, index) => {
		const item = document.createElement('li');
		item.setAttribute('role', 'presentation');
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'suggestion-option';
		button.setAttribute('role', 'option');
		button.dataset.index = String(index);
		const name = document.createElement('span');
		name.className = 'suggestion-main';
		name.textContent = place.name;
		const country = document.createElement('span');
		country.className = 'suggestion-country';
		country.textContent = [place.admin1, place.country].filter((value, i, arr) => value && arr.indexOf(value) === i).join(', ');
		button.append(name, country);
		item.append(button);
		elements.suggestions.append(item);
	});
	elements.suggestions.hidden = results.length === 0;
	elements.input.setAttribute('aria-expanded', String(results.length > 0));
}

function closeSuggestions() {
	elements.suggestions.hidden = true;
	elements.input.setAttribute('aria-expanded', 'false');
	highlightedSuggestion = -1;
}

function selectHighlighted() {
	if (highlightedSuggestion < 0 || !suggestionResults[highlightedSuggestion]) return false;
	loadPlace(suggestionResults[highlightedSuggestion], { remember: true });
	return true;
}

elements.input.addEventListener('input', () => {
	clearTimeout(searchTimer);
	const query = elements.input.value.trim();
	if (query.length < 2) { closeSuggestions(); return; }
	searchTimer = setTimeout(async () => {
		try { setSuggestions(await geocodeCity(query)); }
		catch (error) { if (error.name !== 'AbortError') closeSuggestions(); }
	}, 240);
});

elements.input.addEventListener('keydown', event => {
	if (elements.suggestions.hidden) return;
	if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
		event.preventDefault();
		highlightedSuggestion = (highlightedSuggestion + (event.key === 'ArrowDown' ? 1 : suggestionResults.length - 1)) % suggestionResults.length;
		$$('.suggestion-option', elements.suggestions).forEach((option, index) => {
			option.setAttribute('aria-selected', String(index === highlightedSuggestion));
		});
	} else if (event.key === 'Enter' && selectHighlighted()) event.preventDefault();
	else if (event.key === 'Escape') closeSuggestions();
});

elements.suggestions.addEventListener('click', event => {
	const button = event.target.closest('.suggestion-option');
	if (!button) return;
	const place = suggestionResults[Number(button.dataset.index)];
	if (place) loadPlace(place, { remember: true });
});

document.addEventListener('click', event => {
	if (!event.target.closest('.search-area')) closeSuggestions();
});

elements.form.addEventListener('submit', async event => {
	event.preventDefault();
	const query = elements.input.value.trim();
	if (!query) { elements.input.focus(); return; }
	closeSuggestions();
	setStatus('Searching for that place…');
	try {
		const results = await geocodeCity(query);
		if (!results.length) {
			setStatus(`We couldn't find “${query}”. Check the spelling or try a nearby city.`, true);
			return;
		}
		await loadPlace(results[0], { remember: true });
	} catch (error) {
		if (error.name !== 'AbortError') setStatus(`Could not search right now. ${error.message}`, true, true);
	}
});

async function loadPlace(place, { remember = false, clearStatus = true } = {}) {
	if (!place || !Number.isFinite(Number(place.latitude)) || !Number.isFinite(Number(place.longitude))) {
		setStatus('That location does not have valid coordinates. Please choose another place.', true);
		return;
	}
	if (activeRequest) activeRequest.abort();
	activeRequest = new AbortController();
	const { signal } = activeRequest;
	currentPlace = { ...place, latitude: Number(place.latitude), longitude: Number(place.longitude) };
	setLoading(true);
	if (clearStatus) setStatus('');
	closeSuggestions();
	elements.city.textContent = currentPlace.name || 'Your location';
	elements.locationMeta.textContent = [currentPlace.admin1, currentPlace.country].filter(Boolean).join(' · ') || `${currentPlace.latitude.toFixed(2)}°, ${currentPlace.longitude.toFixed(2)}°`;
	try {
		const forecastUrl = queryUrl(API.forecast, {
			latitude: currentPlace.latitude,
			longitude: currentPlace.longitude,
			current: WEATHER_VARS,
			hourly: HOURLY_VARS,
			daily: DAILY_VARS,
			forecast_days: 6,
			timezone: 'auto'
		});
		const [forecast, air] = await Promise.all([
			requestJson(forecastUrl, signal),
			requestJson(queryUrl(API.airQuality, { latitude: currentPlace.latitude, longitude: currentPlace.longitude, hourly: 'us_aqi', forecast_days: 1, timezone: 'auto' }), signal).catch(error => {
				if (error.name === 'AbortError') throw error;
				return null;
			})
		]);
		if (signal.aborted) return;
		if (!forecast.current || !forecast.hourly || !forecast.daily) throw new Error('The forecast response was incomplete. Please retry.');
		weatherData = forecast;
		airData = air;
		renderWeather();
		if (remember) storePlace(currentPlace);
		localStorage.setItem(STORAGE.place, JSON.stringify(currentPlace));
		setStatus(air ? '' : 'Air quality data is not available for this location right now.');
		updateClock();
		clearInterval(clockTimer);
		clockTimer = setInterval(updateClock, 60_000);
	} catch (error) {
		if (error.name !== 'AbortError' && !signal.aborted) setStatus(`Unable to load live weather. ${error.message}`, true, true);
	} finally {
		if (!signal.aborted) setLoading(false);
	}
}

function weatherDescription(code) {
	if (code === 0) return 'Clear sky';
	if (code === 1) return 'Mainly clear';
	if (code === 2) return 'Partly cloudy';
	if (code === 3) return 'Overcast';
	if ([45, 48].includes(code)) return 'Foggy';
	if ([51, 53, 55].includes(code)) return 'Drizzle';
	if ([56, 57].includes(code)) return 'Freezing drizzle';
	if ([61, 63, 65].includes(code)) return 'Rain';
	if ([66, 67].includes(code)) return 'Freezing rain';
	if ([71, 73, 75, 77].includes(code)) return 'Snow';
	if ([80, 81, 82].includes(code)) return 'Rain showers';
	if ([85, 86].includes(code)) return 'Snow showers';
	if ([95, 96, 99].includes(code)) return 'Thunderstorm';
	return 'Conditions unavailable';
}

function conditionKind(code) {
	if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(Number(code))) return 'rain';
	if ([71, 73, 75, 77, 85, 86].includes(Number(code))) return 'snow';
	if ([0, 1, 2].includes(Number(code))) return 'sunny';
	return 'cloudy';
}

function weatherIcon(code, isDay = true, className = 'weather-svg') {
	const kind = conditionKind(code);
	const sun = isDay ? '<circle cx="47" cy="42" r="15" fill="currentColor" opacity=".95"/><g stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M47 17v-7M47 74v-7M22 42h-7m71 0h-7M29 24l-5-5m46 46-5-5m0-36 5-5M24 65l5-5"/></g>' : '<path d="M57 20a25 25 0 0 0 25 35A29 29 0 1 1 57 20Z" fill="currentColor" opacity=".92"/><circle cx="77" cy="23" r="2" fill="currentColor"/><circle cx="88" cy="36" r="1.5" fill="currentColor"/>';
	const cloud = '<path d="M29 70h44a17 17 0 0 0 0-34 24 24 0 0 0-45-2A18 18 0 0 0 29 70Z" fill="var(--surface-strong)" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>';
	let details = '';
	if (kind === 'rain') details = '<g stroke="#78c9e6" stroke-width="4" stroke-linecap="round"><path d="m39 77-4 10m19-10-4 10m19-10-4 10"/></g>';
	if (kind === 'snow') details = '<g stroke="#c5e8f4" stroke-width="2.5" stroke-linecap="round"><path d="M37 82v-9m-4 2 8 5m0-5-8 5m21 5v-9m-4 2 8 5m0-5-8 5m20 2v-9m-4 2 8 5m0-5-8 5"/></g>';
	if (kind === 'cloudy') {
		const fog = [45, 48].includes(Number(code)) ? '<g stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M22 78h45M31 86h42"/></g>' : '';
		return `<svg class="${className}" viewBox="0 0 100 100" aria-hidden="true"><path d="M29 70h44a17 17 0 0 0 0-34 24 24 0 0 0-45-2A18 18 0 0 0 29 70Z" fill="var(--surface-strong)" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>${fog}</svg>`;
	}
	if (kind === 'rain' || kind === 'snow') return `<svg class="${className}" viewBox="0 0 100 100" aria-hidden="true">${isDay ? '<g opacity=".84">' + sun + '</g>' : sun}${cloud}${details}</svg>`;
	if (kind === 'sunny') return `<svg class="${className}" viewBox="0 0 100 100" aria-hidden="true">${sun}${Number(code) === 2 ? '<path d="M24 75h46a15 15 0 0 0 0-30 21 21 0 0 0-40-2A16 16 0 0 0 24 75Z" fill="var(--surface-strong)" stroke="currentColor" stroke-width="3"/>' : ''}</svg>`;
	return `<svg class="${className}" viewBox="0 0 100 100" aria-hidden="true"><path d="M29 72h44a17 17 0 0 0 0-34 24 24 0 0 0-45-2A18 18 0 0 0 29 72Z" fill="var(--surface-strong)" stroke="currentColor" stroke-width="3"/></svg>`;
}

function celsius(value) { return Number.isFinite(Number(value)) ? Number(value) : null; }
function convertTemperature(value) {
	const temp = celsius(value);
	if (temp === null) return '—';
	return `${Math.round(unit === 'f' ? temp * 9 / 5 + 32 : temp)}°`;
}
function setUnit(nextUnit) {
	unit = nextUnit;
	localStorage.setItem(STORAGE.unit, unit);
	$$('.unit-button').forEach(button => {
		const selected = button.dataset.unit === unit;
		button.classList.toggle('active', selected);
		button.setAttribute('aria-pressed', String(selected));
	});
	if (weatherData) renderWeather();
}

$$('.unit-button').forEach(button => button.addEventListener('click', () => setUnit(button.dataset.unit)));

function currentHourIndex() {
	const times = weatherData.hourly.time;
	const currentTime = String(weatherData.current.time || '').slice(0, 13);
	const exact = times.findIndex(time => time.slice(0, 13) === currentTime);
	if (exact >= 0) return exact;
	const currentMs = Date.parse(weatherData.current.time);
	if (!Number.isFinite(currentMs)) return 0;
	return times.reduce((best, time, index) => Math.abs(Date.parse(time) - currentMs) < Math.abs(Date.parse(times[best]) - currentMs) ? index : best, 0);
}

function formatTime(time, timezone, options = { hour: 'numeric', minute: '2-digit' }) {
	const parts = String(time).match(/^(\d{4})-(\d{2})-(\d{2})T?(\d{2})?:?(\d{2})?/);
	if (!parts) return String(time).slice(-5);
	const date = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]), Number(parts[4] || 12), Number(parts[5] || 0)));
	return new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(date);
}

function updateClock() {
	if (!weatherData) return;
	const timezone = weatherData.timezone || currentPlace?.timezone || 'UTC';
	const now = new Date();
	elements.localDate.textContent = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: timezone }).format(now);
	elements.localTime.textContent = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: timezone }).format(now);
	if (elements.localDateCompact) elements.localDateCompact.textContent = elements.localDate.textContent;
	if (elements.localTimeCompact) elements.localTimeCompact.textContent = elements.localTime.textContent;
	const localHour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: timezone }).format(now));
	const timePeriod = localHour >= 5 && localHour < 11 ? 'morning' : localHour >= 11 && localHour < 16 ? 'afternoon' : localHour >= 16 && localHour < 20 ? 'evening' : 'night';
	document.body.dataset.timePeriod = timePeriod;
}

function renderWeather() {
	const current = weatherData.current;
	const daily = weatherData.daily;
	const hourly = weatherData.hourly;
	const dayIndex = Math.max(0, daily.time.indexOf(String(current.time).slice(0, 10)));
	const isDay = Number(current.is_day) === 1;
	const code = Number(current.weather_code);
	document.body.dataset.weather = conditionKind(code);
	elements.city.textContent = currentPlace.name || 'Your location';
	elements.locationMeta.textContent = [currentPlace.admin1, currentPlace.country].filter(Boolean).join(' · ') || `${currentPlace.latitude.toFixed(2)}°, ${currentPlace.longitude.toFixed(2)}°`;
	elements.currentTemp.innerHTML = `${convertTemperature(current.temperature_2m).replace('°', '')}<span>°</span>`;
	elements.condition.textContent = weatherDescription(code);
	elements.currentIcon.innerHTML = weatherIcon(code, isDay);
	if (elements.headerLocation) elements.headerLocation.textContent = [currentPlace.name || 'Your location', currentPlace.country].filter(Boolean).join(', ');
	if (elements.headerTemperature) elements.headerTemperature.textContent = `${convertTemperature(current.temperature_2m)} · ${weatherDescription(code)}`;
	if (elements.heroCondition) elements.heroCondition.textContent = weatherDescription(code).toUpperCase();
	elements.feelsLike.textContent = convertTemperature(current.apparent_temperature);
	elements.high.textContent = convertTemperature(daily.temperature_2m_max[dayIndex]);
	elements.low.textContent = convertTemperature(daily.temperature_2m_min[dayIndex]);
	elements.humidity.textContent = Number.isFinite(current.relative_humidity_2m) ? `${Math.round(current.relative_humidity_2m)}%` : '—';
	elements.humidityNote.textContent = current.relative_humidity_2m >= 70 ? 'Humid conditions' : current.relative_humidity_2m <= 30 ? 'Dry conditions' : 'Relative humidity';
	elements.wind.textContent = Number.isFinite(current.wind_speed_10m) ? `${Math.round(current.wind_speed_10m)} km/h` : '—';
	elements.windDirection.textContent = `Direction ${compassDirection(current.wind_direction_10m)}`;
	elements.pressure.textContent = Number.isFinite(current.pressure_msl) ? `${Math.round(current.pressure_msl)} hPa` : '—';
	elements.uv.textContent = Number.isFinite(current.uv_index) ? Number(current.uv_index).toFixed(1).replace(/\.0$/, '') : '—';
	elements.uvNote.textContent = uvDescription(current.uv_index);
	if (elements.heroHumidity) elements.heroHumidity.textContent = Number.isFinite(current.relative_humidity_2m) ? `${Math.round(current.relative_humidity_2m)}%` : '—';
	if (elements.heroWind) elements.heroWind.textContent = Number.isFinite(current.wind_speed_10m) ? `${Math.round(current.wind_speed_10m)} km/h` : '—';
	if (elements.heroPressure) elements.heroPressure.textContent = Number.isFinite(current.pressure_msl) ? `${Math.round(current.pressure_msl)} hPa` : '—';
	elements.chartUnit.textContent = unit === 'c' ? '°C' : '°F';
	elements.updated.textContent = `Updated ${formatTime(current.time, weatherData.timezone)}`;
	renderSun(dayIndex);
	renderAirQuality();
	renderHourly();
	renderWeekly();
	renderEffects(conditionKind(code));
}

function compassDirection(degrees) {
	if (!Number.isFinite(degrees)) return '—';
	return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((degrees % 360) / 45)) % 8];
}

function uvDescription(value) {
	if (!Number.isFinite(value)) return 'Current UV exposure';
	if (value < 3) return 'Low · minimal protection';
	if (value < 6) return 'Moderate · seek shade';
	if (value < 8) return 'High · use sun protection';
	if (value < 11) return 'Very high · limit exposure';
	return 'Extreme · avoid midday sun';
}

function renderSun(index) {
	const sunrise = weatherData.daily.sunrise[index];
	const sunset = weatherData.daily.sunset[index];
	if (!sunrise || !sunset) return;
	elements.sunrise.textContent = formatTime(sunrise, weatherData.timezone);
	elements.sunset.textContent = formatTime(sunset, weatherData.timezone);
	const localEpoch = value => {
		const parts = String(value).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
		return parts ? Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]), Number(parts[4]), Number(parts[5])) : NaN;
	};
	const sunriseMs = localEpoch(sunrise);
	const sunsetMs = localEpoch(sunset);
	const now = localEpoch(weatherData.current.time);
	const progress = Math.max(0, Math.min(100, (now - sunriseMs) / Math.max(1, sunsetMs - sunriseMs) * 100));
	elements.sunProgress.style.width = `${progress}%`;
	elements.sunMarker.style.left = `${progress}%`;
	const minutes = Math.max(0, Math.round((sunsetMs - sunriseMs) / 60_000));
	elements.daylight.textContent = `${Math.floor(minutes / 60)}h ${minutes % 60}m daylight`;
}

function renderAirQuality() {
	const times = airData?.hourly?.time;
	const values = airData?.hourly?.us_aqi;
	if (!times || !values?.length) {
		elements.airValue.textContent = '—';
		elements.airLabel.textContent = 'Unavailable';
		elements.airDescription.textContent = 'AQI data not provided';
		elements.airMeter.style.width = '0%';
		return;
	}
	const target = String(weatherData.current.time).slice(0, 13);
	let index = times.findIndex(time => time.slice(0, 13) === target);
	if (index < 0) index = Math.min(currentHourIndex(), values.length - 1);
	const value = values[index];
	if (!Number.isFinite(value)) { elements.airLabel.textContent = 'Unavailable'; return; }
	const bands = value <= 50 ? ['Good', 'Air quality is satisfactory'] : value <= 100 ? ['Moderate', 'Acceptable for most people'] : value <= 150 ? ['Unhealthy for sensitive groups', 'Sensitive groups may be affected'] : value <= 200 ? ['Unhealthy', 'Consider limiting prolonged outdoor activity'] : value <= 300 ? ['Very unhealthy', 'Reduce outdoor exertion'] : ['Hazardous', 'Avoid prolonged outdoor exposure'];
	elements.airValue.textContent = String(Math.round(value));
	elements.airLabel.textContent = bands[0];
	elements.airDescription.textContent = 'US AQI · Open-Meteo';
	elements.airMeter.style.width = `${Math.max(3, Math.min(100, value / 3.5))}%`;
	elements.airFootnote.textContent = bands[1];
}

function renderHourly() {
	const hourly = weatherData.hourly;
	const start = currentHourIndex();
	const forecast = hourly.time.slice(start, start + 24).map((time, offset) => ({
		time,
		temperature: hourly.temperature_2m[start + offset],
		precipitation: hourly.precipitation_probability?.[start + offset],
		code: hourly.weather_code[start + offset],
		isDay: hourly.is_day?.[start + offset] !== 0
	})).filter(item => Number.isFinite(item.temperature));
	elements.hourly.innerHTML = forecast.map((item, index) => `<div class="hour-item ${index === 0 ? 'now' : ''}" title="${escapeHtml(weatherDescription(item.code))}"><span class="hour-time">${index === 0 ? 'Now' : formatTime(item.time, weatherData.timezone, { hour: 'numeric' })}</span>${weatherIcon(item.code, item.isDay, 'hour-icon')}<strong class="hour-temp">${convertTemperature(item.temperature)}</strong><span class="hour-rain">${Number.isFinite(item.precipitation) ? `${Math.round(item.precipitation)}% rain` : '— rain'}</span></div>`).join('');
	renderChart(forecast);
}

function renderChart(forecast) {
	if (!forecast.length) { elements.chart.innerHTML = ''; return; }
	const width = 1000;
	const height = 220;
	const left = 22;
	const right = 22;
	const top = 34;
	const bottom = 180;
	const values = forecast.map(item => unit === 'f' ? item.temperature * 9 / 5 + 32 : item.temperature);
	const min = Math.min(...values);
	const max = Math.max(...values);
	const range = Math.max(max - min, 4);
	const points = values.map((value, index) => ({
		x: left + (forecast.length === 1 ? 0 : index * (width - left - right) / (forecast.length - 1)),
		y: bottom - ((value - (min - range * .15)) / (range * 1.3)) * (bottom - top),
		value,
		time: forecast[index].time,
		condition: weatherDescription(forecast[index].code),
		index
	}));
	const path = points.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
	const area = `${path} L${points.at(-1).x},${bottom} L${points[0].x},${bottom} Z`;
	const labelIndexes = new Set([0, Math.floor((points.length - 1) / 3), Math.floor((points.length - 1) * 2 / 3), points.length - 1]);
	const grid = [0, 1, 2].map(row => {
		const y = top + row * ((bottom - top) / 2);
		return `<line class="chart-gridline" x1="${left}" y1="${y}" x2="${width - right}" y2="${y}"/>`;
	}).join('');
	const labels = points.filter(point => labelIndexes.has(point.index)).map(point => `<text class="chart-label" x="${point.x}" y="210" text-anchor="middle">${escapeHtml(formatTime(point.time, weatherData.timezone, { hour: 'numeric' }))}</text>`).join('');
	const temps = points.filter((point, index) => index % 4 === 0 || index === points.length - 1).map(point => `<text class="chart-temperature" x="${point.x}" y="${Math.max(18, point.y - 13)}" text-anchor="middle">${Math.round(point.value)}°</text>`).join('');
	const circles = points.map(point => `<circle class="chart-point" cx="${point.x}" cy="${point.y}" r="3.5" tabindex="0" role="button" aria-label="${escapeHtml(formatTime(point.time, weatherData.timezone))}, ${Math.round(point.value)} degrees, ${escapeHtml(point.condition)}" data-index="${point.index}"/>`).join('');
	elements.chart.innerHTML = `<defs><linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity=".25"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>${grid}<path class="chart-area" d="${area}"/><path class="chart-line" d="${path}"/>${temps}${circles}${labels}`;
	elements.chart._forecast = points;
}

function showChartTooltip(point, circle) {
	if (!point) return;
	const rect = elements.chart.getBoundingClientRect();
	const wrapRect = elements.chartWrap.getBoundingClientRect();
	const x = (Number(circle.getAttribute('cx')) / 1000) * rect.width + rect.left - wrapRect.left;
	const y = (Number(circle.getAttribute('cy')) / 220) * rect.height + rect.top - wrapRect.top;
	elements.chartTooltip.innerHTML = `<strong>${Math.round(point.value)}°${unit.toUpperCase()}</strong><br>${escapeHtml(formatTime(point.time, weatherData.timezone))} · ${escapeHtml(point.condition)}`;
	elements.chartTooltip.style.left = `${x}px`;
	elements.chartTooltip.style.top = `${y}px`;
	elements.chartTooltip.hidden = false;
}

elements.chart.addEventListener('pointerover', event => {
	const circle = event.target.closest('.chart-point');
	if (circle) showChartTooltip(elements.chart._forecast?.[Number(circle.dataset.index)], circle);
});
elements.chart.addEventListener('pointerout', event => { if (event.target.closest('.chart-point')) elements.chartTooltip.hidden = true; });
elements.chart.addEventListener('focusin', event => {
	const circle = event.target.closest('.chart-point');
	if (circle) showChartTooltip(elements.chart._forecast?.[Number(circle.dataset.index)], circle);
});
elements.chart.addEventListener('focusout', () => { elements.chartTooltip.hidden = true; });

function renderWeekly() {
	const daily = weatherData.daily;
	const currentDate = String(weatherData.current.time).slice(0, 10);
	const start = daily.time.findIndex(date => date > currentDate);
	const days = daily.time.slice(start >= 0 ? start : 1, (start >= 0 ? start : 1) + 5).map((date, offset) => {
		const index = (start >= 0 ? start : 1) + offset;
		return { date, code: daily.weather_code[index], high: daily.temperature_2m_max[index], low: daily.temperature_2m_min[index], rain: daily.precipitation_probability_max?.[index] };
	}).filter(day => Number.isFinite(day.high) && Number.isFinite(day.low));
	const minAll = Math.min(...days.map(day => day.low));
	const maxAll = Math.max(...days.map(day => day.high));
	elements.weekly.innerHTML = days.map((day, index) => {
		const low = Number(day.low);
		const high = Number(day.high);
		const span = Math.max(1, maxAll - minAll);
		const left = (low - minAll) / span * 100;
		const width = Math.max(5, (high - low) / span * 100);
		const date = new Date(`${day.date}T12:00:00Z`);
		const dayName = index === 0 ? 'Tomorrow' : new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' }).format(date);
		const dateLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date);
		const chance = Number.isFinite(day.rain) ? `${Math.round(day.rain)}% rain` : 'Rain —';
		return `<article class="forecast-row"><div class="forecast-day">${escapeHtml(dayName)}<span class="forecast-date">${escapeHtml(dateLabel)}</span></div><div class="forecast-icon-wrap">${weatherIcon(day.code, true, 'forecast-icon')}<span>${escapeHtml(weatherDescription(day.code))}</span></div><div class="forecast-temps">${convertTemperature(high)}<span>${convertTemperature(low)}</span></div><div class="temp-range" aria-hidden="true"><span style="left:${left}%;width:${width}%"></span></div><div class="rain-chance">${chance}</div></article>`;
	}).join('');
}

function renderEffects(kind) {
	elements.effects.replaceChildren();
	if (kind !== 'rain' && kind !== 'snow') return;
	const count = kind === 'rain' ? 46 : 32;
	const fragment = document.createDocumentFragment();
	for (let index = 0; index < count; index += 1) {
		const particle = document.createElement('span');
		particle.className = 'weather-particle';
		particle.style.setProperty('--x', `${Math.random() * 100}%`);
		particle.style.setProperty('--size', `${kind === 'rain' ? 1 + Math.random() * 1.5 : 3 + Math.random() * 4}px`);
		particle.style.setProperty('--length', `${kind === 'rain' ? 13 + Math.random() * 11 : 3}px`);
		particle.style.setProperty('--opacity', `${.2 + Math.random() * .5}`);
		particle.style.setProperty('--duration', `${kind === 'rain' ? 1 + Math.random() * 1.4 : 5 + Math.random() * 7}s`);
		particle.style.setProperty('--delay', `${Math.random() * -12}s`);
		fragment.append(particle);
	}
	elements.effects.append(fragment);
}

function escapeHtml(value) {
	return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function getHistory() {
	const items = safeRead(STORAGE.history, []);
	return Array.isArray(items) ? items.filter(place => place && Number.isFinite(Number(place.latitude)) && Number.isFinite(Number(place.longitude))) : [];
}

function storePlace(place) {
	const history = getHistory().filter(item => !(Number(item.latitude) === place.latitude && Number(item.longitude) === place.longitude));
	history.unshift({ ...place, latitude: Number(place.latitude), longitude: Number(place.longitude) });
	localStorage.setItem(STORAGE.history, JSON.stringify(history.slice(0, 4)));
	renderHistory();
}

function renderHistory() {
	const history = getHistory();
	elements.recent.replaceChildren();
	if (!history.length) {
		const empty = document.createElement('p');
		empty.className = 'empty-recent';
		empty.textContent = 'Your searched places will appear here.';
		elements.recent.append(empty);
		return;
	}
	history.forEach(place => {
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'recent-place';
		button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>';
		const copy = document.createElement('span');
		const name = document.createElement('strong');
		name.textContent = place.name || 'Your location';
		const meta = document.createElement('small');
		meta.textContent = [place.admin1, place.country].filter(Boolean).join(', ') || `${Number(place.latitude).toFixed(2)}°, ${Number(place.longitude).toFixed(2)}°`;
		copy.append(name, meta);
		button.append(copy);
		button.addEventListener('click', () => loadPlace(place));
		elements.recent.append(button);
	});
}

elements.clearHistory.addEventListener('click', () => {
	localStorage.removeItem(STORAGE.history);
	renderHistory();
});

elements.locationButton.addEventListener('click', () => {
	if (!navigator.geolocation) { setStatus('Location services are not supported by this browser.', true); return; }
	elements.locationButton.disabled = true;
	elements.locationButton.querySelector('span').textContent = 'Finding your location…';
	navigator.geolocation.getCurrentPosition(position => {
		const place = { name: 'Your location', country: '', admin1: '', latitude: position.coords.latitude, longitude: position.coords.longitude, timezone: 'auto' };
		elements.locationButton.querySelector('span').textContent = 'Use my location';
		elements.locationButton.disabled = false;
		loadPlace(place, { remember: true });
	}, error => {
		elements.locationButton.querySelector('span').textContent = 'Use my location';
		elements.locationButton.disabled = false;
		const message = error.code === 1 ? 'Location access was denied. Allow location access in your browser and try again.' : error.code === 2 ? 'Your location could not be determined. Try again or search for a city.' : 'Location request timed out. Please try again.';
		setStatus(message, true);
	}, { enableHighAccuracy: false, timeout: 12_000, maximumAge: 300_000 });
});

async function refreshWeather() {
	if (!currentPlace) return;
	await loadPlace(currentPlace, { clearStatus: true });
}
elements.refreshButton.addEventListener('click', refreshWeather);

elements.themeToggle.addEventListener('click', () => {
	const light = !document.body.classList.contains('light');
	document.body.classList.toggle('light', light);
	localStorage.setItem(STORAGE.theme, light ? 'light' : 'dark');
	elements.themeToggle.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
});

function initTheme() {
	const saved = localStorage.getItem(STORAGE.theme);
	const light = saved === 'light';
	document.body.classList.toggle('light', light);
	elements.themeToggle.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
}

function initNavigation() {
	const links = $$('.side-link, .forecast-tab');
	const sections = links.map(link => $(link.getAttribute('href'))).filter(Boolean);
	if (!('IntersectionObserver' in window)) return;
	const observer = new IntersectionObserver(entries => {
		const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
		if (visible) links.forEach(link => link.classList.toggle('active', link.hash === `#${visible.target.id}`));
	}, { rootMargin: '-15% 0px -70% 0px', threshold: [0, .2, .5] });
	sections.forEach(section => observer.observe(section));
}

async function init() {
	initTheme();
	setUnit(unit);
	renderHistory();
	initNavigation();
	const saved = safeRead(STORAGE.place, null);
	if (saved && Number.isFinite(Number(saved.latitude)) && Number.isFinite(Number(saved.longitude))) {
		await loadPlace(saved);
	} else {
		try {
			const places = await geocodeCity('London');
			await loadPlace(places.find(place => place.countryCode === 'GB') || places[0]);
		} catch (error) {
			if (error.name !== 'AbortError') setStatus(`Could not load the initial forecast. ${error.message}`, true, true);
		}
	}
}

init();
