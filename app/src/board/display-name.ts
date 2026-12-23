// Names people go by on a shared board. A name is untrusted display text that anyone can set to anything. It never
// proves who someone is, never grants access, and two people may use the same one. The Worker decides `mine` from the
// signed-in identity, which it never sends. No email or account name is involved.

/** California parks, landmarks and recreation areas. A new browser profile gets one until its user picks a name. */
export const placeNames: readonly string[] = [
  "Alabama Hills", "Andrew Molera", "Angel Island", "Anza-Borrego", "Año Nuevo", "Big Basin", "Big Bear Lake", "Big Sur",
  "Bixby Bridge", "Bodie", "Burney Falls", "Butano", "Cabrillo", "Calaveras Big Trees", "Carpinteria", "Castle Crags",
  "Castle Rock", "Channel Islands", "Chino Hills", "Convict Lake", "Crystal Cove", "Cuyamaca", "Death Valley", "Desolation Wilderness",
  "Devils Postpile", "Devils Punchbowl", "El Capitan", "Emerald Bay", "Folsom Lake", "Fort Ross", "Garrapata", "Gaviota",
  "Glacier Point", "Golden Gate", "Griffith Park", "Half Dome", "Henry Coe", "Hetch Hetchy", "Humboldt Redwoods", "Jack London",
  "Jedediah Smith", "Joshua Tree", "June Lake", "Kings Canyon", "Lake Arrowhead", "Lake Berryessa", "Lake Oroville", "Lake Sonoma",
  "Lake Tahoe", "Lands End", "Lassen Peak", "Lava Beds", "Leo Carrillo", "Limekiln", "Malakoff Diggins", "Malibu Creek",
  "Mammoth Lakes", "McWay Falls", "Mendocino Headlands", "Mission Peak", "Mojave Preserve", "Mono Lake", "Montaña de Oro", "Morro Bay",
  "Mount Diablo", "Mount San Jacinto", "Mount Shasta", "Mount Tamalpais", "Mount Whitney", "Muir Woods", "Natural Bridges", "Palomar Mountain",
  "Pfeiffer Beach", "Pigeon Point", "Pinnacles", "Pismo Beach", "Plumas-Eureka", "Point Arena", "Point Dume", "Point Lobos",
  "Point Mugu", "Point Reyes", "Prairie Creek", "Red Rock Canyon", "Refugio", "Russian Gulch", "Salt Point", "Salton Sea",
  "Samuel P. Taylor", "Seacliff", "Sequoia", "Shasta Lake", "Sue-meg", "Sugarloaf Ridge", "Sutter Buttes", "Topanga",
  "Torrey Pines", "Trinity Alps", "Trona Pinnacles", "Tuolumne Meadows", "Van Damme", "Vasquez Rocks", "Whiskeytown", "Wilder Ranch",
  "Yosemite",
];
export const nameLimit = 40;

/** One line of plain visible text, or undefined. Both the browser and the Worker pass every name through this. */
export function cleanName(input: unknown): string | undefined {
  if (typeof input !== "string" || input.length > 400) return;
  const text = input.normalize("NFC")
    .replace(/[\s\p{Z}]/gu, " ")
    .replace(/\p{C}/gu, "") // Controls, invisible joiners and text-direction overrides.
    .replace(/(\p{M}{2})\p{M}+/gu, "$1") // Stacked accents that spill over nearby lines.
    .replace(/ +/g, " ").trim();
  const name = [...text].slice(0, nameLimit).join("").trim();
  // "You" is how the app marks your own windows.
  return /[\p{L}\p{N}\p{S}\p{P}]/u.test(name) && !/^(you|me)$/i.test(name) ? name : undefined;
}

export const placeName = () => placeNames[Math.floor(Math.random() * placeNames.length)];

/** Up to two letters for an avatar. */
export const initials = (name: string) => name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map(word => [...word][0].toUpperCase()).join("");

/** How the Worker credits someone to someone else, for presence and anything else that shows an author. */
export type Attribution = { name: string; mine: boolean };

/** `owner` and `viewer` are verified identity digests. Only the comparison leaves the Worker. */
export const attribute = (name: string, owner: string, viewer: string): Attribution => ({ name, mine: owner === viewer });
