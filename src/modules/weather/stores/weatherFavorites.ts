import { computed, shallowRef, type ShallowRef } from 'vue'
import { loadWeatherFavoritesStorage, saveWeatherFavoritesStorage } from '@/modules/weather/services/weatherFavoritesStorage'
import type { WeatherFavoriteCity, WeatherFavoriteMessage } from '@/modules/weather/types/weatherFavorites'
import type { WeatherLocation } from '@/modules/weather/types/weather'
import { createWeatherFavoriteCity, favoriteCityToWeatherLocation, getWeatherFavoriteIdentity } from '@/modules/weather/utils/weatherFavoriteIdentity'

export function createWeatherFavorites(selectedLocation: ShallowRef<WeatherLocation | null>, selectLocation: (location: WeatherLocation) => Promise<boolean>) {
  const favoriteCities = shallowRef<WeatherFavoriteCity[]>([])
  const favoriteMessage = shallowRef<WeatherFavoriteMessage | null>(null)

  const hasSelectedFavorite = computed(() => {
    if (!selectedLocation.value) return false

    const selectedIdentity = getWeatherFavoriteIdentity(selectedLocation.value)
    return favoriteCities.value.some(
      (favorite) => getWeatherFavoriteIdentity(favorite) === selectedIdentity,
    )
  })
  function initializeFavorites() {
    const result = loadWeatherFavoritesStorage()

    if (result.ok) {
      favoriteCities.value = result.data?.favoriteCities ?? []
      favoriteMessage.value = null
      return
    }

    favoriteCities.value = []
    favoriteMessage.value =
      result.error === 'storageUnavailable' ? 'storageError' : 'invalidStorage'
  }

  function commitFavoriteCities(nextFavorites: WeatherFavoriteCity[]) {
    const result = saveWeatherFavoritesStorage(nextFavorites)

    if (!result.ok) {
      favoriteMessage.value = 'storageError'
      return false
    }

    favoriteCities.value = nextFavorites
    return true
  }

  function addSelectedLocationToFavorites() {
    if (!selectedLocation.value) {
      return false
    }

    const selectedIdentity = getWeatherFavoriteIdentity(selectedLocation.value)
    const alreadySaved = favoriteCities.value.some(
      (favorite) => getWeatherFavoriteIdentity(favorite) === selectedIdentity,
    )

    if (alreadySaved) {
      favoriteMessage.value = 'duplicate'
      return false
    }

    const nextFavorite = createWeatherFavoriteCity(selectedLocation.value)
    const saved = commitFavoriteCities([...favoriteCities.value, nextFavorite])

    if (saved) {
      favoriteMessage.value = 'saved'
    }

    return saved
  }

  function removeFavoriteCity(favoriteId: string) {
    const nextFavorites = favoriteCities.value.filter(
      (favorite) => favorite.id !== favoriteId,
    )

    if (nextFavorites.length === favoriteCities.value.length) {
      return false
    }

    const saved = commitFavoriteCities(nextFavorites)

    if (saved) {
      favoriteMessage.value = 'removed'
    }

    return saved
  }

  async function selectFavoriteCity(favorite: WeatherFavoriteCity) {
    return selectLocation(favoriteCityToWeatherLocation(favorite))
  }

  function clearFavoriteMessage() {
    favoriteMessage.value = null
  }

  function synchronizeFavoriteCities(nextFavorites: WeatherFavoriteCity[]) {
    favoriteCities.value = [...nextFavorites]
    favoriteMessage.value = null
  }

  return { favoriteCities, favoriteMessage, hasSelectedFavorite, initializeFavorites, addSelectedLocationToFavorites, removeFavoriteCity, selectFavoriteCity, clearFavoriteMessage, synchronizeFavoriteCities }
}
