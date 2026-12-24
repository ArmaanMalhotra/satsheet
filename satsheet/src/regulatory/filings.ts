/**
 * Which filings probably apply, from the user's answers. A question that has not been answered stays a question:
 * nothing here defaults to "not needed". A filing whose rule text was not read says "check with the regulator".
 */
import type { LinkBudgetInput, RegulatoryConfig } from '../model/types';
import { SOURCES, type SourceId } from './sources';

export type FilingState = 'likely' | 'unlikely' | 'question' | 'check-regulator';

export interface Filing {
  id: string;
  title: string;
  state: FilingState;
  why: string;
  timing?: string;
  source?: SourceId;
}

/** Amateur-satellite space-station segments in 47 CFR 97.207(c)(2) relevant to small satellites, MHz. */
export const US_AMATEUR_SEGMENTS_MHZ: readonly (readonly [number, number])[] = [
  [144, 146], [435, 438], [2400, 2450], [5830, 5850], [10450, 10500], [24000, 24050],
];

export function filings(cfg: RegulatoryConfig, links: Pick<LinkBudgetInput, 'name' | 'frequencyMHz' | 'direction'>[]): Filing[] {
  const a = cfg.answers ?? {};
  const out: Filing[] = [];
  const admin = cfg.administration;

  /* ---- national radio licence ---- */
  if (!admin) {
    out.push({ id: 'national', title: 'National radio and space licence', state: 'question', why: 'Which country will license the spacecraft? Usually the one your company is established in.' });
  } else if (admin === 'us') {
    if (a.amateur === undefined || a.experimental === undefined) {
      out.push({ id: 'fcc-type', title: 'FCC licence type', state: 'question', why: 'Answer the amateur and experimental questions to narrow this down to Part 25, Part 5 or Part 97.' });
    } else if (a.amateur && a.pecuniary === undefined) {
      out.push({ id: 'fcc-type', title: 'FCC licence type', state: 'question', source: 'fcc97_207', why: 'Part 97 (amateur) is open only if nobody has a commercial interest in the communications. Answer that question.' });
    } else if (a.amateur && a.pecuniary === false) {
      out.push({
        id: 'fcc-97', title: 'FCC Part 97 notification (amateur space station)', state: 'likely', source: 'fcc97_207',
        why: 'An amateur licensee controls the station and notifies the FCC. The notification includes a debris mitigation statement.',
        timing: 'Within 30 days of launch vehicle determination and at least 90 days before integration; again within 7 days of the first transmission.',
      });
    } else if (a.experimental) {
      out.push({
        id: 'fcc-5', title: 'FCC Part 5 experimental licence', state: 'likely', source: 'fcc5_64',
        why: 'For technology trials, not for a commercial service. It needs its own debris statement.', timing: 'File before launch; check the current processing time with the FCC.',
      });
    } else {
      out.push({
        id: 'fcc-25', title: 'FCC Part 25 space station authorization', state: 'likely', source: 'fcc25_102',
        why: 'A US-licensed commercial satellite needs one before it transmits. The streamlined checklist below shows whether 25.122 is open to you. FCC Form 312 and Schedule S, filed in ICFS.',
      });
    }
  } else if (admin === 'uk') {
    out.push({ id: 'uk-caa', title: 'UK orbital operator licence (Civil Aviation Authority)', state: 'likely', source: 'ukCaa', why: 'Covers procuring the launch of and operating a satellite. The regulator reviews debris mitigation and shares spectrum answers with Ofcom.' });
    out.push({ id: 'uk-ofcom', title: 'ITU filing and spectrum licensing through Ofcom', state: 'likely', source: 'ukOfcom', why: 'Ofcom submits UK satellite network filings to the ITU.' });
  } else {
    out.push({ id: 'national', title: `Radio licence and space authorization in ${cfg.administrationName?.trim() || 'your country'}`, state: 'likely', source: 'ituArt9', why: 'ITU RR 18.1: no transmitting station without a licence from the government it is subject to. Ask your spectrum regulator, and your space agency about a space activity licence. National rules are not encoded here.' });
  }

  /* ---- US market access for others ---- */
  if (admin && admin !== 'us') {
    out.push({
      id: 'us-market', title: 'FCC US market access', source: 'fcc25_137',
      ...(a.usMarketAccess === undefined
        ? { state: 'question' as const, why: 'Will earth stations in the United States communicate with the satellite?' }
        : a.usMarketAccess
          ? { state: 'likely' as const, why: 'A satellite licensed elsewhere needs FCC market access to serve US earth stations, with debris information like a US applicant.' }
          : { state: 'unlikely' as const, why: 'You answered that no US earth station will be used. FCC rules then do not apply to the radio side.' }),
    });
  }

  /* ---- ITU ---- */
  out.push({
    id: 'itu', title: 'ITU satellite network filing', state: 'likely', source: 'ituArt9',
    why: 'Filed by your administration, never by the company. It covers advance publication, coordination where required, and notification.',
    timing: 'Advance publication no earlier than 7 years and preferably at least 2 years before bringing into use; the network must be in use within 7 years.',
  });

  /* ---- amateur coordination ---- */
  if (a.amateur === undefined) {
    out.push({ id: 'amateur', title: 'Amateur frequency coordination (IARU)', state: 'question', why: 'Will the satellite use amateur-satellite frequencies?' });
  } else if (!a.amateur) {
    out.push({ id: 'amateur', title: 'Amateur frequency coordination (IARU)', state: 'unlikely', source: 'iaru', why: 'You answered that no amateur frequencies are used.' });
  } else {
    out.push({
      id: 'amateur', title: 'Amateur frequency coordination (IARU)', state: 'likely', source: 'iaru',
      why: 'Amateur satellites are expected to coordinate their frequencies with the IARU before the national filing.', timing: 'Start as soon as the frequencies and the responsible amateur operator are known.',
    });
    if (a.pecuniary !== false) {
      out.push({
        id: 'amateur-commercial', title: 'Amateur bands and commercial use', state: a.pecuniary ? 'likely' : 'question', source: admin === 'us' ? 'fcc97_207' : 'ituAmateur',
        why: a.pecuniary
          ? 'You answered that there is a commercial interest. Amateur service is defined as being without pecuniary interest, so plan for other frequencies and a normal licence.'
          : 'Does anyone have a commercial interest in these communications? If so, amateur frequencies are the wrong route.',
      });
    }
    const outside = admin === 'us' ? links.filter((l) => l.direction === 'downlink' && !US_AMATEUR_SEGMENTS_MHZ.some(([lo, hi]) => l.frequencyMHz >= lo && l.frequencyMHz <= hi)) : [];
    if (outside.length) {
      out.push({ id: 'amateur-segments', title: 'Downlinks outside the encoded amateur segments', state: 'check-regulator', source: 'fcc97_207', why: `${outside.map((l) => `${l.name} (${l.frequencyMHz} MHz)`).join(', ')}: these need a different licence, or check 97.207(c)(2) for the exact segment.` });
    }
  }

  /* ---- remote sensing ---- */
  if (a.imagesEarth === undefined) {
    out.push({ id: 'noaa', title: 'Remote sensing licence', state: 'question', why: 'Does the spacecraft take images or other sensing data of the Earth?' });
  } else if (a.imagesEarth === 'no') {
    out.push({ id: 'noaa', title: 'Remote sensing licence', state: 'unlikely', source: 'noaa', why: 'You answered that it does not sense the Earth.' });
  } else if (a.imagesEarth === 'assurance-only') {
    out.push({ id: 'noaa', title: 'NOAA remote sensing licence', state: 'unlikely', source: 'noaa', why: '15 CFR 960.2 leaves out instruments used mainly for mission assurance, such as star trackers. Confirm with NOAA if a camera can see the ground.' });
  } else {
    const usLink = a.usRemoteSensing ?? (admin === 'us' ? true : undefined);
    if (usLink === undefined) {
      out.push({ id: 'noaa', title: 'NOAA remote sensing licence', state: 'question', source: 'noaa', why: 'Is the system operated from the United States, or by a US person?' });
    } else if (usLink) {
      out.push({ id: 'noaa', title: 'NOAA remote sensing licence (CRSRA)', state: 'likely', source: 'noaa', why: '15 CFR 960.2 covers private remote sensing systems operated in the US or by a US person. NOAA assigns tier 1, 2 or 3 depending on what is already available elsewhere.', timing: 'NOAA decides within 60 days of a complete application (960.7).' });
    } else {
      out.push({ id: 'noaa', title: 'NOAA remote sensing licence', state: 'unlikely', source: 'noaa', why: 'You answered that there is no US operation or US person. Your own country may have a remote sensing law (several do); this is not encoded here.' });
    }
  }
  return out.map((f) => (f.source && SOURCES[f.source].basis !== 'text' && f.state !== 'question' ? { ...f, state: 'check-regulator' as const } : f));
}

/** FCC material is shown only when the FCC has a say. */
export const fccApplies = (cfg: RegulatoryConfig): boolean => cfg.administration === 'us' || cfg.answers?.usMarketAccess === true;
