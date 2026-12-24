/**
 * Every rule text used by src/regulatory: what it is, where to read it, and the date it was read.
 * `RULES_CHECKED` is a constant, not "today": the UI compares it with the current date and warns when it is old.
 */
export const RULES_CHECKED = '2026-12-23';
/** Rules older than this many days get a "check again" warning in the UI. */
export const RULES_STALE_AFTER_DAYS = 120;

export interface RuleSource {
  /** Short citation shown next to a number. */
  cite: string;
  title: string;
  url: string;
  /** Date the text itself was read (ISO). */
  checked: string;
  /** 'text' = the rule text was read; 'search' = only secondary/search-result information. */
  basis: 'text' | 'search';
  note?: string;
}

const s = (cite: string, title: string, url: string, note?: string, basis: RuleSource['basis'] = 'text'): RuleSource => ({
  cite, title, url, checked: RULES_CHECKED, basis, ...(note ? { note } : {}),
});

const ecfr47 = (sec: string) => `https://www.ecfr.gov/current/title-47/section-${sec}`;
const BULK = 'Read in the GPO bulk copy of the eCFR, Title 47 as amended to 18 Dec 2026.';
const ITU_RR = 'https://www.itu.int/pub/R-REG-RR-2024';
const FCC_26_47 = 'https://docs.fcc.gov/public/attachments/FCC-26-47A1.pdf';

export const SOURCES = {
  fcc25_122: s('47 CFR 25.122', 'Streamlined small space station authorization', ecfr47('25.122'), BULK),
  fcc25_114: s('47 CFR 25.114(d)(14)', 'Space station applications: orbital debris mitigation', ecfr47('25.114'), BULK),
  fcc25_208: s('47 CFR 25.208', 'Power flux-density limits', ecfr47('25.208'), BULK),
  fcc25_102: s('47 CFR 25.102', 'Station authorization required', ecfr47('25.102'), BULK),
  fcc25_137: s('47 CFR 25.137', 'US market access for non-US-licensed space stations', ecfr47('25.137'), BULK),
  fcc5_64: s('47 CFR 5.54, 5.64', 'Experimental licences and their debris statement', ecfr47('5.64'), BULK),
  fcc97_207: s('47 CFR 97.207, 97.113', 'Amateur space stations; prohibited communications', ecfr47('97.207'), BULK),
  fccPart100: s('FCC 26-47, Appendix A (47 CFR Part 100)', 'Space Modernization Report and Order, released 23 Jul 2026', FCC_26_47,
    'Adopted, but not in effect: the FCC must first announce an effective date (para. 320).'),
  fccTransition: s('DA 26-1080', 'FCC public notice, 7 Oct 2026: Part 25 controls until the Part 100 effective date', 'https://docs.fcc.gov/public/attachments/DA-26-1080A1.pdf'),
  ituArt21: s('ITU RR No. 21.16, Table 21-4', 'Radio Regulations (2024 edition, Rev. WRC-23), power flux-density limits', ITU_RR),
  ituArt9: s('ITU RR 9.1, 11.2, 11.44, 18.1', 'Advance publication, notification, bringing into use, licence from an administration', ITU_RR),
  ituAmateur: s('ITU RR 1.56, 1.57, 25.11', 'Amateur and amateur-satellite service definitions and duties', ITU_RR),
  nasaStd: s('NASA-STD-8719.14C', 'Process for Limiting Orbital Debris (5 Nov 2021, listed as active)', 'https://standards.nasa.gov/standard/NASA/NASA-STD-871914'),
  das: s('NASA DAS', 'Debris Assessment Software and its user guide', 'https://orbitaldebris.jsc.nasa.gov/mitigation/debris-assessment-software.html', 'User guide for DAS 3.2 read.'),
  ostrom: s('Ostrom 2017 (NASA), Fig. 10', 'Population density under the orbit by inclination, 2015 and 2050', 'https://ntrs.nasa.gov/citations/20170008876',
    'Values digitised from the figure, about ±3 %.'),
  bacon: s('Bacon & Matney 2016 (NASA), Fig. 7', 'Latitude bias in re-entry risk: up to about 14 % higher at high inclination', 'https://ntrs.nasa.gov/citations/20160006341'),
  esa: s('ESSB-ST-U-007 Issue 1 Rev. 1', 'ESA Space Debris Mitigation Requirements, 23 Oct 2025', 'https://sdup.esoc.esa.int/', 'Binding on ESA projects; often used as the reference in Europe.'),
  ukCaa: s('UK CAA CAP 2210', 'Guidance for orbital operator licence applicants (4th edition)', 'https://www.caa.co.uk/publication/download/18909'),
  ukOfcom: s('Ofcom satellite filings', 'UK filings to the ITU go through Ofcom', 'https://www.ofcom.org.uk/spectrum/space-and-satellites/', 'Procedure text not read; follow the link.', 'search'),
  noaa: s('15 CFR Part 960', 'NOAA licensing of private remote sensing space systems', 'https://space.commerce.gov/regulations/commercial-remote-sensing-regulatory-affairs/licensing/',
    'Read in the GPO bulk copy of the eCFR, Title 15, December 2026.'),
  iaru: s('IARU coordination', 'Amateur satellite frequency coordination request', 'https://www.iaru.org/reference/satellites/'),
} satisfies Record<string, RuleSource>;

export type SourceId = keyof typeof SOURCES;

export const NOT_LEGAL_ADVICE = 'Engineering screening, not legal advice. Your licensing authority decides which rules apply and what it accepts.';
