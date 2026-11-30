/**
 * Google Maps style for dark mode on Android (iOS Apple Maps uses `userInterfaceStyle` instead).
 * Muted slate tones matching the app's dark palette, so routes and photo pins stand out.
 */
export const darkMapStyle = [
  { elementType: 'geometry', stylers: [{ color: '#1b2129' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#9aa3ae' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#12161c' }] },
  { featureType: 'administrative', elementType: 'geometry', stylers: [{ color: '#2e3742' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#202832' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#1d2b26' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2a333e' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#12161c' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#36404c' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#242c36' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0e1a24' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#4a5a6a' }] },
];
