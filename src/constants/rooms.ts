import { SurfaceType } from "../../types.ts";

export const ROOM_PRESETS = [
  "Camera da letto",
  "Cucina",
  "Salotto",
  "Bagno",
  "Corridoio",
  "Ingresso",
  "Studio",
  "Sala da pranzo",
  "Ripostiglio",
  "Lavanderia",
  "Garage",
  "Taverna",
];

export const DEFAULT_HEIGHT = 2.70;
export const DEFAULT_PAINT_PRICE = 13.00;

export const PAINT_TYPES = [
  { name: 'Sikkens Tex Acril', price: 13.00, description: 'Idropittura traspirante' },
  { name: 'Sigma Brandicolor', price: 14.50, description: 'Idropittura opaca per interni' },
  { name: 'Sigma Textosil', price: 16.00, description: 'Pittura silossanica per interni' },
  { name: 'Sigma Renova Isotop', price: 18.50, description: 'Pittura isolante antimacchia' },
  { name: 'Sigma Polysatin', price: 21.00, description: 'Smalto murale satinato' },
  { name: 'Sigma Thermo Active', price: 23.00, description: 'Pittura anticondensa termoisolante' },
  { name: 'Calce del Brenta Vivasan', price: 26.00, description: 'Finitura minerale naturale alla calce' },
  { name: 'Sigma Contour', price: 22.50, description: 'Smalto poliuretanico di alta qualità' },
];

export const SURFACE_LABELS: Record<SurfaceType, string> = {
  [SurfaceType.WALLS]: 'Solo pareti',
  [SurfaceType.CEILING]: 'Solo soffitto',
  [SurfaceType.ALL]: 'Pareti e soffitto'
};

export const COMMON_EXTRAS = [
  { name: "Tinteggiatura", defaultPrice: DEFAULT_PAINT_PRICE, type: 'per_sqm' },
  { name: "Lavorazione", defaultPrice: 1.00, type: 'fixed' },
  { name: "Pittura a calce", defaultPrice: 18.00, type: 'per_sqm' },
  { name: "Rimozione carta da parati", defaultPrice: 10.00, type: 'per_sqm' },
  { name: "Verniciatura termo", defaultPrice: 50.00, type: 'fixed' },
  { name: "Verniciatura porta interna", defaultPrice: 85.00, type: 'fixed' },
  { name: "Verniciatura serramento", defaultPrice: 60.00, type: 'fixed' },
  { name: "Trattamento antiumidità", defaultPrice: 20.00, type: 'per_sqm' },
  { name: "Trattamento antimuffa", defaultPrice: 8.00, type: 'per_sqm' },
  { name: "Pittura anticondensa", defaultPrice: 16.00, type: 'per_sqm' },
  { name: "Raschiatura", defaultPrice: 6.00, type: 'per_sqm' },
  { name: "Mano di isolante", defaultPrice: 4.00, type: 'per_sqm' },
  { name: "Rasatura a gesso", defaultPrice: 18.00, type: 'per_sqm' },
  { name: "Stuccatura", defaultPrice: 40.00, type: 'fixed' },
  { name: "Copertura mobili", defaultPrice: 50.00, type: 'fixed' },
];