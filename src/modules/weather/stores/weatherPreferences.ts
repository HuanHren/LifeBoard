import { shallowRef } from 'vue'
import {
  clearAmapKey as clearStoredAmapKey,
  loadWeatherAmapPreferences,
  saveAmapKey as saveStoredAmapKey,
  saveAutoLocationOnHome,
  type WeatherAmapMessage,
  type WeatherAmapStorageError,
} from '@/modules/weather/services/weatherAmapStorage'
import {
  clearCaiyunToken as clearStoredCaiyunToken,
  loadWeatherProviderPreferences,
  saveCaiyunToken as saveStoredCaiyunToken,
  saveWeatherProviderPreference,
} from '@/modules/weather/services/weatherProviderStorage'
import type { WeatherProviderId, WeatherProviderMessage, WeatherProviderStorageError } from '@/modules/weather/types/weatherProvider'

/** Browser persistence and preference state only. The facade coordinates request invalidation. */
export function createWeatherPreferences(getDefaultProvider: () => WeatherProviderId) {
  const provider = shallowRef<WeatherProviderId>(getDefaultProvider())
  let hasExplicitProvider = false
  const hasCaiyunToken = shallowRef(false)
  const providerMessage = shallowRef<WeatherProviderMessage | null>(null)
  const providerPersistenceError = shallowRef<WeatherProviderStorageError | null>(null)
  const hasAmapKey = shallowRef(false)
  const autoLocationOnHome = shallowRef(false)
  const amapMessage = shallowRef<WeatherAmapMessage | null>(null)
  const amapPersistenceError = shallowRef<WeatherAmapStorageError | null>(null)

  function initializeProviderPreferences() {
    const result = loadWeatherProviderPreferences(getDefaultProvider())

    if (result.ok) {
      hasExplicitProvider = result.data.hasExplicitProvider
      provider.value = result.data.provider
      hasCaiyunToken.value = result.data.hasCaiyunToken
      providerPersistenceError.value = null
      return
    }

    hasExplicitProvider = false
    provider.value = 'openMeteo'
    hasCaiyunToken.value = false
    providerPersistenceError.value = result.error
  }

  function refreshDefaultProvider() {
    if (!hasExplicitProvider && !providerPersistenceError.value) provider.value = getDefaultProvider()
  }

  function initializeAmapPreferences() {
    const result = loadWeatherAmapPreferences()

    if (result.ok) {
      hasAmapKey.value = result.data.hasAmapKey
      autoLocationOnHome.value = result.data.autoLocationOnHome
      amapPersistenceError.value = null
      return
    }

    hasAmapKey.value = false
    autoLocationOnHome.value = false
    amapPersistenceError.value = result.error
  }

  function setProvider(nextProvider: WeatherProviderId, beforeCommit: () => void) {
    const result = saveWeatherProviderPreference(nextProvider)
    if (!result.ok) {
      providerPersistenceError.value = result.error
      providerMessage.value = null
      return false
    }

    beforeCommit()
    hasExplicitProvider = true
    provider.value = nextProvider
    providerPersistenceError.value = null
    providerMessage.value = 'providerSaved'
    return true
  }

  function saveCaiyunToken(tokenInput: string) {
    const result = saveStoredCaiyunToken(tokenInput)
    if (!result.ok) {
      providerPersistenceError.value = result.error
      providerMessage.value = null
      return false
    }

    hasCaiyunToken.value = true
    providerPersistenceError.value = null
    providerMessage.value = 'tokenSaved'
    return true
  }

  function clearCaiyunToken() {
    const result = clearStoredCaiyunToken()
    if (!result.ok) {
      providerPersistenceError.value = result.error
      providerMessage.value = null
      return false
    }

    hasCaiyunToken.value = false
    providerPersistenceError.value = null
    providerMessage.value = 'tokenCleared'
    return true
  }

  function clearProviderMessage() {
    providerMessage.value = null
    providerPersistenceError.value = null
  }

  function saveAmapKey(keyInput: string) {
    const result = saveStoredAmapKey(keyInput)

    if (!result.ok) {
      amapPersistenceError.value = result.error
      amapMessage.value = null
      return false
    }

    hasAmapKey.value = true
    amapPersistenceError.value = null
    amapMessage.value = 'amapKeySaved'
    return true
  }

  function clearAmapKey() {
    const result = clearStoredAmapKey()

    if (!result.ok) {
      amapPersistenceError.value = result.error
      amapMessage.value = null
      return false
    }

    hasAmapKey.value = false
    amapPersistenceError.value = null
    amapMessage.value = 'amapKeyCleared'
    return true
  }

  function setAutoLocationOnHome(enabled: boolean) {
    const result = saveAutoLocationOnHome(enabled)

    if (!result.ok) {
      amapPersistenceError.value = result.error
      amapMessage.value = null
      return false
    }

    autoLocationOnHome.value = enabled
    amapPersistenceError.value = null
    amapMessage.value = 'autoLocationSaved'
    return true
  }

  function clearAmapMessage() {
    amapMessage.value = null
    amapPersistenceError.value = null
  }

  function synchronizeProvider(nextProvider: WeatherProviderId) {
    hasExplicitProvider = false
    provider.value = nextProvider
    hasCaiyunToken.value = false
    providerMessage.value = null
    providerPersistenceError.value = null
    amapMessage.value = null
    amapPersistenceError.value = null
  }

  return {
    provider, hasCaiyunToken, providerMessage, providerPersistenceError, hasAmapKey,
    autoLocationOnHome, amapMessage, amapPersistenceError,
    initializeProviderPreferences, initializeAmapPreferences, setProvider, saveCaiyunToken,
    clearCaiyunToken, clearProviderMessage, saveAmapKey, clearAmapKey, setAutoLocationOnHome,
    clearAmapMessage, synchronizeProvider, refreshDefaultProvider,
  }
}
