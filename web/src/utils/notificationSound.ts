/**
 * Utility functions for playing notification sounds
 */

/**
 * Gets the API base URL from environment or defaults to localhost:8000
 */
function getApiBaseUrl(): string {
  return (import.meta as any).env?.VITE_API_URL || "http://localhost:8000";
}

/**
 * Plays a notification sound from the server's media directory
 * @param soundPath - Path to the sound file relative to /media (e.g., "notification.mp3")
 * @param volume - Volume level between 0 and 1 (default: 0.7)
 */
export function playNotificationSound(
  soundPath: string = "notification.mp3",
  volume: number = 0.7
): void {
  try {
    // Create audio element - use the backend API endpoint
    const audio = new Audio(`${getApiBaseUrl()}/media/${soundPath}`);

    // Set volume (clamp between 0 and 1)
    audio.volume = Math.max(0, Math.min(1, volume));

    // Play the sound
    audio.play().catch((error) => {
      console.warn("Failed to play notification sound:", error);
    });
  } catch (error) {
    console.warn("Error creating notification sound:", error);
  }
}

/**
 * Preloads a notification sound for faster playback
 * @param soundPath - Path to the sound file relative to /media
 */
export function preloadNotificationSound(
  soundPath: string = "notification.mp3"
): void {
  try {
    const audio = new Audio(`${getApiBaseUrl()}/media/${soundPath}`);
    audio.preload = "auto";
    // Load the audio
    audio.load();
  } catch (error) {
    console.warn("Error preloading notification sound:", error);
  }
}
