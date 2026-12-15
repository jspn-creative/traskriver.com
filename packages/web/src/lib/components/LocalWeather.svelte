<script lang="ts">
	import { fly } from "svelte/transition";
	import { cubicOut } from "svelte/easing";

	let weather = $state<any>(null);
	let sunTimes = $state<{ sunrise: string; sunset: string } | null>(null);
	let loading = $state(true);

	$effect(() => {
		const fetchWeather = async () => {
			try {
				const res = await fetch(
					"https://api.open-meteo.com/v1/forecast?latitude=45.4562&longitude=-123.844&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=America%2FLos_Angeles&daily=sunrise,sunset",
				);
				const data = (await res.json()) as {
					current: unknown;
					daily?: { sunrise?: string[]; sunset?: string[] };
				};
				weather = data.current;
				if (data.daily?.sunrise?.[0] && data.daily?.sunset?.[0]) {
					sunTimes = {
						sunrise: new Date(data.daily.sunrise[0]).toLocaleTimeString("en-US", {
							hour: "numeric",
							minute: "2-digit",
						}),
						sunset: new Date(data.daily.sunset[0]).toLocaleTimeString("en-US", {
							hour: "numeric",
							minute: "2-digit",
						}),
					};
				}
			} catch (e) {
				// silently fall through to error state
			} finally {
				loading = false;
			}
		};
		void fetchWeather();
	});

	const getWeatherDescription = (code: number) => {
		if (code === 0) return "Clear sky";
		if (code <= 3) return "Partly cloudy";
		if (code <= 48) return "Foggy";
		if (code <= 55) return "Drizzle";
		if (code <= 65) return "Rain";
		if (code <= 75) return "Snow";
		if (code <= 82) return "Rain showers";
		if (code >= 95) return "Thunderstorm";
		return "Unknown";
	};

	const getWindDir = (deg: number) => {
		const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
		return dirs[Math.round(deg / 45) % 8];
	};
</script>

<div in:fly={{ y: 16, duration: 700, delay: 200, easing: cubicOut }} class="flex flex-col px-5 py-8 md:px-12">
	<div class="mb-2">
		<h2 class="text-2xs tracking-label text-secondary font-medium uppercase">Current Weather</h2>
		<p class="font-display text-primary text-xl font-semibold tracking-tight">Tillamook, OR</p>
	</div>

	{#if loading}
		<div class="flex flex-1 items-center justify-center">
			<div class="border-secondary h-5 w-5 animate-spin rounded-full border-2 border-t-transparent"></div>
		</div>
	{:else if weather}
		<div in:fly={{ y: 10, duration: 500, delay: 400, easing: cubicOut }} class="flex flex-col gap-6">
			<div class="border-sepia flex flex-col gap-1 border-b pb-6">
				<div class="mt-1 flex items-baseline gap-3">
					<span class="font-display text-primary text-4xl">{Math.round(weather.temperature_2m)}°</span>
					<span class="text-secondary text-sm">{getWeatherDescription(weather.weather_code)}</span>
				</div>
				<span class="text-secondary mt-1 text-xs">Feels like {Math.round(weather.apparent_temperature)}°</span>
			</div>

			<div class="border-sepia grid grid-cols-2 gap-x-4 gap-y-6 border-b pb-6">
				<div class="flex flex-col gap-1.5">
					<span class="text-2xs tracking-label text-secondary font-medium uppercase">Wind</span>
					<span class="text-primary font-mono text-sm">{weather.wind_speed_10m} mph {getWindDir(weather.wind_direction_10m)}</span>
				</div>
				<div class="flex flex-col gap-1.5">
					<span class="text-2xs tracking-label text-secondary font-medium uppercase">Humidity</span>
					<span class="text-primary font-mono text-sm">{weather.relative_humidity_2m}%</span>
				</div>
				<div class="flex flex-col gap-1.5">
					<span class="text-2xs tracking-label text-secondary font-medium uppercase">Precipitation</span>
					<span class="text-primary font-mono text-sm">{weather.precipitation} in</span>
				</div>
				{#if sunTimes}
					<div class="flex flex-col gap-1.5">
						<span class="text-2xs tracking-label text-secondary font-medium uppercase">Sunrise</span>
						<span class="text-primary font-mono text-sm">{sunTimes.sunrise}</span>
					</div>
					<div class="flex flex-col gap-1.5">
						<span class="text-2xs tracking-label text-secondary font-medium uppercase">Sunset</span>
						<span class="text-primary font-mono text-sm">{sunTimes.sunset}</span>
					</div>
				{/if}
			</div>

			<div class="mt-auto">
				<div class="flex items-center gap-2">
					<div class="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-700 shadow-sm shadow-emerald-700/40"></div>
					<span class="text-secondary text-xs font-medium">Weather Data Live</span>
				</div>
				<p class="text-2xs text-secondary/60 mt-2 pl-3.5 leading-tight">Updated hourly.</p>
			</div>
		</div>
	{:else}
		<div class="flex flex-1 items-center justify-center">
			<p class="text-secondary text-sm">Weather data unavailable.</p>
		</div>
	{/if}
</div>
