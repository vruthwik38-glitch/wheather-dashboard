# SKYCAST — Live Weather Dashboard

SKYCAST is a responsive, no-build weather dashboard built with plain HTML, CSS, and JavaScript. It uses live forecast and geocoding data from [Open-Meteo](https://open-meteo.com/) and requires no API key.

## Features

- Sidebar-led dashboard with live location search, chart-first current conditions, compact weather metrics, and a five-day outlook panel.
- Search locations worldwide with live city suggestions and keyboard navigation.
- Current conditions, feels-like temperature, today's high/low, humidity, wind, pressure, UV, sunrise, and sunset.
- 24-hour temperature chart with interactive points, hourly weather icons, and precipitation probability.
- Five-day daily forecast with high/low ranges and precipitation probability.
- Current US AQI when available from Open-Meteo Air Quality; clearly reports when the service has no data for a location.
- Celsius/Fahrenheit display, browser geolocation, recent places, and saved last location.
- Layered nature scenes that shift from morning and afternoon through sunset and night, adapting their colors and atmosphere to live weather; nighttime applies the Midnight Theme with deep navy glass, cyan highlights, and glowing weather icons.
- Responsive layouts, accessible controls, reduced-motion support, loading states, and retryable errors.

## Run locally

Open `index.html` in a browser, or serve the project directory with any static web server. No package installation or build step is needed. Use HTTPS or `localhost` when testing browser geolocation; browsers restrict location access on insecure origins.

## APIs

- Geocoding: `https://geocoding-api.open-meteo.com/v1/search`
- Forecast: `https://api.open-meteo.com/v1/forecast`
- Air quality: `https://air-quality-api.open-meteo.com/v1/air-quality`

The browser requests data directly from these services. Search and forecast failures are reported in the interface; air-quality data is optional and may not be available everywhere. Open-Meteo data is subject to its [terms and attribution requirements](https://open-meteo.com/en/terms).

## Deploy to GitHub Pages

1. Commit the project files to a GitHub repository.
2. In the repository, open **Settings → Pages**.
3. Select **Deploy from a branch**, then choose the branch and folder containing `index.html` (usually `main` and `/ (root)`).
4. Save and open the published Pages URL. HTTPS is enabled by GitHub Pages and is required for geolocation.

## Project files

- `index.html` — semantic dashboard structure and accessible controls.
- `style.css` — visual design, animations, weather themes, and responsive breakpoints.
- `script.js` — Open-Meteo requests, search, rendering, chart, persistence, and interactions.

The additional empty CSS/JS files in the starter workspace are not required by the current single-page implementation.
