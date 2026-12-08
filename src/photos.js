// Photos from Wikimedia Commons (free licenses). Authors and licenses: assets/photos/CREDITS.json
import alps from './assets/photos/alps.jpg';
import atsHero from './assets/photos/ats-hero.jpg';
import atsRoad from './assets/photos/ats-road.jpg';
import borderQueue from './assets/photos/border-queue.jpg';
import busStation from './assets/photos/bus-station.jpg';
import cityNight from './assets/photos/city-night.jpg';
import coachBlue from './assets/photos/coach-blue.jpg';
import coachRed from './assets/photos/coach-red.jpg';
import coachWorkshop from './assets/photos/coach-workshop.jpg';
import containers from './assets/photos/containers.jpg';
import ets2Hero from './assets/photos/ets2-hero.jpg';
import serpentine from './assets/photos/serpentine.jpg';
import tanker from './assets/photos/tanker.jpg';
import truckStop from './assets/photos/truck-stop.jpg';
import viewpoint from './assets/photos/viewpoint.jpg';
import workshop from './assets/photos/workshop.jpg';
import credits from './assets/photos/CREDITS.json';

export const photos = {
  alps, atsHero, atsRoad, borderQueue, busStation, cityNight, coachBlue, coachRed, coachWorkshop,
  containers, ets2Hero, serpentine, tanker, truckStop, viewpoint, workshop,
};

export const heroFor = game => (game === 'ats' ? atsHero : borderQueue);
export const roadFor = game => (game === 'ats' ? atsRoad : ets2Hero);

export { credits };
