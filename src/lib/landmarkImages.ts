/**
 * One real, recognizable landmark photo per circuit city. Sourced via Wikipedia's
 * `Special:FilePath` redirect (stable, freely-licensed images, no need to know Commons'
 * hashed upload paths) rather than hosting copies — every URL below was verified to resolve
 * to a real `image/jpeg` response. Keyed by RaceWeekend.circuitName (OpenF1's circuit_short_name).
 */
const WIKIPEDIA_FILES: Record<string, string> = {
  Sakhir: "Bahrain_Fort.jpg",
  Jeddah: "King_Fahd's_Fountain.jpg",
  Melbourne: "Eureka_Tower.jpg",
  Suzuka: "MountFuji.jpg",
  Shanghai: "Oriental_Pearl_Tower.jpg",
  Miami: "Miami_Skyline.jpg",
  Imola: "Le_due_torri_di_Bologna.jpg",
  "Monte Carlo": "Casino_Monte-Carlo.jpg",
  Montreal: "Olympic_Stadium_(Montreal).jpg",
  Catalunya: "Sagrada_Familia_01.jpg",
  Spielberg: "Austrian_Alps.jpg",
  Silverstone: "Big_Ben.jpg",
  Hungaroring: "Hungarian_Parliament_Building.jpg",
  "Spa-Francorchamps": "Atomium.jpg",
  Zandvoort: "Zaanse_Schans.jpg",
  Monza: "Milan_Cathedral.jpg",
  Baku: "Flame_Towers.jpg",
  Singapore: "Marina_Bay_Sands.jpg",
  Austin: "Texas_State_Capitol.jpg",
  "Mexico City": "El_Ángel_de_la_Independencia.jpg",
  Interlagos: "São_Paulo_Skyline.jpg",
  "Las Vegas": "Las_Vegas_Strip.jpg",
  Lusail: "Doha_Skyline.jpg",
  "Yas Marina Circuit": "Abu_Dhabi_Skyline.jpg",
  "Kuala Lumpur": "Petronas_Towers.jpg",
  Madring: "Puerta_de_Alcalá.jpg",
};

export function getLandmarkImageUrl(circuitName: string): string | null {
  const file = WIKIPEDIA_FILES[circuitName];
  if (!file) return null;
  return `https://en.wikipedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}`;
}
