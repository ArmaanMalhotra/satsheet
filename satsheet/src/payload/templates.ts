/** Starting points for a new imaging payload. The example is a generic 5 m class imager with illustrative numbers, not a product. */
import type { PayloadBand, PayloadConfig } from '../model/types';

export function emptyPayload(): PayloadConfig {
  return { kind: 'linescan', bands: [{ id: 'band_1', name: 'Band 1' }], collection: 'duty' };
}

const band = (id: string, name: string, wavelength: string, bandwidth: string, quantumEfficiency: string): PayloadBand => ({
  id, name, wavelength, bandwidth, transmittance: '54 %', quantumEfficiency, atmTransmittance: '80 %', radiance: '100 W/m^2/um',
});

export function examplePayload(): PayloadConfig {
  return {
    name: 'Example 5 m multispectral imager',
    kind: 'linescan',
    pixelPitch: '5.5 um',
    focalLength: '580 mm',
    aperture: '95 mm',
    obscuration: '47 mm',
    pixelsAcross: '4096',
    maxImagingRate: '4000 Hz',
    bitDepth: '12',
    compression: '4.5',
    lowestAltitude: '450 km',
    offNadir: '20 deg',
    integrationTime: '0.5 ms',
    smearLimit: '1',
    readNoise: '13',
    coadds: '8',
    bands: [
      band('band_blue', 'Blue', '490 nm', '65 nm', '50 %'),
      band('band_green', 'Green', '560 nm', '35 nm', '55 %'),
      band('band_red', 'Red', '665 nm', '30 nm', '45 %'),
      band('band_nir', 'Near infrared', '842 nm', '115 nm', '25 %'),
    ],
    collection: 'duty',
    imagingTimePerOrbit: '3 min',
  };
}
