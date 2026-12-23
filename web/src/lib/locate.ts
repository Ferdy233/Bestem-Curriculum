import { ApiError } from "./api";

export const locate = () =>
  new Promise<GeolocationCoordinates>((done, fail) =>
    navigator.geolocation
      ? navigator.geolocation.getCurrentPosition(
          (p) => done(p.coords),
          (e) => fail(new ApiError(400, e.code === 1 ? "Location is blocked. Allow location for this site in your browser's settings, then try again." : "Couldn't find where you are. Turn on location on your phone and try again.")),
          { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
        )
      : fail(new ApiError(400, "This browser can't share its location. Try another browser.")),
  );

/** Reads "5.6037, -0.1870", or the place's own point in a full Google Maps link. */
export function readPlace(text: string) {
  const m = text.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ?? text.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  const lat = Number(m?.[1]), lng = Number(m?.[2]);
  return m && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
