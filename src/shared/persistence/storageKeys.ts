/** Persistent browser keys. Changing a string here requires an explicit migration. */
export const storageKeys = Object.freeze({
  theme: 'lifeboard-theme',
  language: 'lifeboard.language',
  weatherLocation: 'lifeboard-weather-location',
  weatherForecastCache: 'lifeboard.weather.forecastCache.v1',
  weatherFavorites: 'lifeboard-weather-favorite-cities',
  weatherProvider: 'lifeboard.weather.provider',
  weatherCaiyunToken: 'lifeboard.weather.caiyunToken',
  weatherAmapKey: 'lifeboard.weather.amapKey',
  weatherAutoLocationOnHome: 'lifeboard.weather.autoLocationOnHome',
  todos: 'lifeboard.todos',
  bookmarks: 'lifeboard.bookmarks',
} as const)
