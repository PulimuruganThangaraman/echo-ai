import { createContext, useContext } from 'react'

// Shared by every platform console screen: the API client, the signed-in user,
// permission checks and the platform dashboard figures.
export const PlatformContext = createContext(null)

export function usePlatform() {
  return useContext(PlatformContext)
}
