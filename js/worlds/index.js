// Premade worlds that ship with Playerr. Play them, or copy one into Studio as a starting point.
import island from './island.js';
import neon from './neon-city.js';
import alpine from './alpine.js';
import obby from './obby.js';
import museum from './museum.js';
import desert from './desert.js';
import hideseek from './hide-seek.js';
import horror from './horror.js';
import airport from './airport.js';
export { GAME_TEMPLATES } from './game-templates.js';

export const PREMADE = [airport, island, neon, hideseek, horror, alpine, obby, museum, desert];
export const premade = id => PREMADE.find(w => w.id === id) || null;
const thumbs = new Set(PREMADE.map(w => w.id));
export const thumbFor = id => (thumbs.has(id) ? `/img/worlds/${id}.jpg` : null);

// Empty starter templates for Studio
export const TEMPLATES = [
  { id: 'baseplate', name: 'Baseplate', desc: 'A flat grass baseplate, like a blank canvas.', gradient: 'linear-gradient(135deg,#4f7a32,#8fbf5a)', def: () => ({ base: 'baseplate', env: { time: 14 }, parts: [] }) },
  { id: 'islandT', name: 'Island terrain', desc: 'An empty tropical island with forests and ocean.', gradient: 'linear-gradient(135deg,#0f6f8f,#3fb8a9)', def: () => ({ base: 'island', env: { time: 15, seed: Math.floor(Math.random() * 999) }, parts: [] }) },
  { id: 'alpineT', name: 'Mountains', desc: 'An empty alpine valley with a lake.', gradient: 'linear-gradient(135deg,#1f3b4d,#e9eef2)', def: () => ({ base: 'alpine', env: { time: 10, seed: Math.floor(Math.random() * 999) }, parts: [] }) },
  { id: 'desertT', name: 'Desert', desc: 'Dunes and mesas at sunset.', gradient: 'linear-gradient(135deg,#5a1f12,#ffb15e)', def: () => ({ base: 'desert', env: { time: 17.5, seed: Math.floor(Math.random() * 999) }, parts: [] }) },
  { id: 'cityT', name: 'City ground', desc: 'A flat asphalt ground for building a city.', gradient: 'linear-gradient(135deg,#1b1d22,#5a5d63)', def: () => ({ base: 'city', env: { time: 20 }, parts: [] }) },
  { id: 'voidT', name: 'Sky', desc: 'Nothing but sky — great for obbies.', gradient: 'linear-gradient(135deg,#3a8dde,#ffe27a)', def: () => ({ base: 'void', env: { time: 13, voidY: -30 }, parts: [] }) },
];
