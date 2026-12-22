import { californiaCities } from "./california-cities.ts";

export const drawingAnimals: readonly string[] = [
  "Badger", "Bat", "Bobcat", "Condor", "Coyote", "Crab", "Dolphin", "Egret",
  "Falcon", "Fox", "Gecko", "Heron", "Hummingbird", "Jackrabbit", "Lynx", "Marmot",
  "Monarch", "Newt", "Octopus", "Otter", "Owl", "Pelican", "Quail", "Raven",
  "Salamander", "Sandpiper", "Seal", "Tortoise", "Trout", "Whale",
];

export function drawingTitle(): string {
  const city = californiaCities[Math.floor(Math.random() * californiaCities.length)];
  const animal = drawingAnimals[Math.floor(Math.random() * drawingAnimals.length)];
  return `${city} ${animal}`;
}
