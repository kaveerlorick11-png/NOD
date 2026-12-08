import { DEFAULT_CODES, NamingKey } from '../types';

export const NATIONAL_ANNEX_STANDARD_NAME = 'ISO 19650-2:2018 (National Annex)';

export const CORK_DOCKLANDS_STANDARD_NAME =
  'Cork Docklands Information Standard (ISO 19650)';

export const INFORMATION_STANDARD_OPTIONS: string[] = [
  NATIONAL_ANNEX_STANDARD_NAME,
  CORK_DOCKLANDS_STANDARD_NAME,
  'BS 1192:2007+A2:2016',
  'ISO 19650 International / US Annex',
];

export interface StandardCodeItem {
  code: string;
  description: string;
  explanation?: string;
}

export interface NationalAnnexStatusItem extends StandardCodeItem {
  group: 'Work in Progress' | 'Shared' | 'Contract';
  shortLabel: string;
  revisionRule: string;
}

export const NATIONAL_ANNEX_SPEC = {
  name: NATIONAL_ANNEX_STANDARD_NAME,
  containers: {
    project: [{ code: '20497', description: 'Project Name' }] as StandardCodeItem[],
    originator: [{ code: 'NOD', description: 'Nicholas O Dwyer' }] as StandardCodeItem[],
    functionalBreakdown: [
      { code: 'ZZ', description: 'all volumes/systems' },
      { code: 'XX', description: 'no volume/system applicable' },
    ] as StandardCodeItem[],
    spatialBreakdown: [
      { code: 'ZZ', description: 'multiple spatial zones' },
      { code: 'XX', description: 'not associated with any spatial zone' },
    ] as StandardCodeItem[],
    form: [
      { code: 'AF', description: 'Animation file (of a model)' },
      { code: 'AG', description: 'Agenda' },
      { code: 'AD', description: 'Administration Document' },
      { code: 'AS', description: 'Assessment' },
      { code: 'BQ', description: 'Bill of quantities' },
      { code: 'CA', description: 'Calculations' },
      { code: 'CE', description: 'Certificate' },
      { code: 'CR', description: 'Clash rendition' },
      { code: 'CM', description: 'Combined Model (combined multidiscipline model)' },
      { code: 'CC', description: 'Contract' },
      { code: 'CO', description: 'Correspondence' },
      { code: 'DB', description: 'Database' },
      { code: 'DR', description: 'Drawing' },
      { code: 'DT', description: 'Data Transfer' },
      { code: 'EM', description: 'Email' },
      { code: 'FF', description: 'Financial' },
      { code: 'FN', description: 'File Note' },
      { code: 'GD', description: 'Geographical Information System (GIS) dataset' },
      { code: 'HS', description: 'Health & Safety' },
      { code: 'IM', description: 'Image (excluding photographs)' },
      { code: 'IE', description: 'Information Exchange File' },
      { code: 'IV', description: 'Invoice' },
      { code: 'IS', description: 'Issue Sheet' },
      { code: 'LT', description: 'Letter' },
      { code: 'M2', description: 'Model - Two dimensional' },
      { code: 'M3', description: 'Model - Three dimensional' },
      { code: 'MI', description: 'Minutes' },
      { code: 'MO', description: 'Memo' },
      { code: 'MR', description: 'Model rendition' },
      { code: 'MS', description: 'Method statement' },
      { code: 'OM', description: 'O&M Manuals' },
      { code: 'PC', description: 'Payment Certificates' },
      { code: 'PH', description: 'Photograph' },
      { code: 'TS', description: 'Timesheet' },
      { code: 'PP', description: 'Presentation' },
      { code: 'VR', description: 'Video recording' },
      { code: 'PR', description: 'Programme' },
      { code: 'PO', description: 'Purchase order' },
      { code: 'QA', description: 'Quality assurance/Quality Control' },
      { code: 'QC', description: 'Quality control' },
      { code: 'QE', description: 'Quote' },
      { code: 'RG', description: 'Register' },
      { code: 'RP', description: 'Report' },
      { code: 'RI', description: 'Request for information' },
      { code: 'RD', description: 'Room Data Sheet' },
      { code: 'SA', description: 'Schedule of Accommodation' },
      { code: 'SH', description: 'Schedule or table' },
      { code: 'SW', description: 'Scope of Works' },
      { code: 'SK', description: 'Sketch' },
      { code: 'SN', description: 'Snagging list' },
      { code: 'SP', description: 'Specifications' },
      { code: 'SR', description: 'Standards' },
      { code: 'SU', description: 'Survey' },
      { code: 'TE', description: 'Template' },
      { code: 'VS', description: 'Visualization' },
    ] as StandardCodeItem[],
    discipline: [
      { code: 'A', description: 'Architecture' },
      { code: 'B', description: 'Building Surveyor' },
      { code: 'C', description: 'Civil Engineering' },
      { code: 'D', description: 'Demolition/Dismantling' },
      { code: 'E', description: 'Electrical Engineering' },
      { code: 'F', description: 'Facilities/Asset management' },
      { code: 'G', description: 'Ground Engineering' },
      { code: 'H', description: 'Highways and Transport Engineering' },
      { code: 'L', description: 'Landscape Architecture' },
      { code: 'M', description: 'Mechanical Engineering' },
      { code: 'O', description: 'Other Discipline' },
      { code: 'P', description: 'Public Health Engineering' },
      { code: 'Q', description: 'Quantity Surveying / Cost Consultancy' },
      { code: 'R', description: 'Project Management' },
      { code: 'S', description: 'Structural Engineering' },
      { code: 'T', description: 'Town and Country Planning and Building Control' },
      { code: 'W', description: 'Water Engineering' },
      { code: 'X', description: 'Non-Discipline Specific or Not Applicable' },
      { code: 'Y', description: 'Topographical Surveying' },
      { code: 'Z', description: 'Multiple Disciplines' },
    ] as StandardCodeItem[],
  },
  numberingStages: [
    { code: '00', description: 'All Stages' },
    { code: '01', description: 'Conceptual' },
    { code: '02', description: 'Preliminary' },
    { code: '03', description: 'Detailed Design' },
    { code: '04', description: 'Areas Provided' },
    { code: '05', description: 'Scope Drawings' },
    { code: '06', description: 'Environmental' },
    { code: '07', description: 'Investigations' },
    { code: '08', description: 'Planning' },
    { code: '09', description: 'Public Consultation' },
    { code: '10', description: 'Sketches and Figures' },
    { code: '11', description: 'Fire Certificate' },
    { code: '12', description: 'Land Issues' },
  ] as StandardCodeItem[],
  statusCodes: [
    {
      code: 'S0',
      group: 'Work in Progress',
      shortLabel: 'Work in Progress (WIP)',
      description: 'Information container being developed within a task team or discipline',
      revisionRule: 'Preliminary revision and version (P01.01, P01.02, P01.0n, etc.)',
    },
    {
      code: 'S1',
      group: 'Shared',
      shortLabel: 'Suitable for Co-ordination',
      description:
        'Information containers that are suitable for geometrical and/or non-geometrical co-ordination within a delivery team',
      revisionRule: 'Preliminary revision (P01, P02, P03, etc.)',
    },
    {
      code: 'S2',
      group: 'Shared',
      shortLabel: 'Suitable for Information',
      description:
        'Information containers that are suitable for information or reference by other task teams or disciplines within a delivery team',
      revisionRule: 'Preliminary revision (P01, P02, P03, etc.)',
    },
    {
      code: 'S3',
      group: 'Shared',
      shortLabel: 'Suitable for Review & Comment',
      description:
        'Information containers that are suitable for review and comment within a delivery team',
      revisionRule: 'Preliminary revision (P01, P02, P03, etc.)',
    },
    {
      code: 'S4',
      group: 'Shared',
      shortLabel: 'Suitable for Stage Approval (Lead Appointed Party)',
      description:
        'Information containers that are suitable for review and authorisation by a lead appointed party',
      revisionRule: 'Preliminary revision (P01, P02, P03, etc.)',
    },
    {
      code: 'S5',
      group: 'Shared',
      shortLabel: 'Suitable for Stage Acceptance (Appointing Party)',
      description:
        'Information containers that are suitable for review and acceptance by an appointing party',
      revisionRule: 'Preliminary revision (P01, P02, P03, etc.)',
    },
    {
      code: 'A1',
      group: 'Contract',
      shortLabel: 'Contract: Brief',
      description: 'Brief',
      revisionRule: 'Contractual revision (C01, C02, C03, etc)',
    },
    {
      code: 'A2',
      group: 'Contract',
      shortLabel: 'Contract: Concept Design',
      description: 'Concept Design',
      revisionRule: 'Contractual revision (C01, C02, C03, etc)',
    },
    {
      code: 'A3',
      group: 'Contract',
      shortLabel: 'Contract: Preliminary Design',
      description: 'Preliminary Design',
      revisionRule: 'Contractual revision (C01, C02, C03, etc)',
    },
    {
      code: 'A4',
      group: 'Contract',
      shortLabel: 'Contract: Detailed Design',
      description: 'Detailed Design',
      revisionRule: 'Contractual revision (C01, C02, C03, etc)',
    },
    {
      code: 'A5',
      group: 'Contract',
      shortLabel: 'Contract: For Construction',
      description: 'For Construction',
      revisionRule: 'Contractual revision (C01, C02, C03, etc)',
    },
  ] as NationalAnnexStatusItem[],
  contractNote:
    'Information containers where there are no comments from the party being invited: Authorize or Accept',
  revisionCodes: [
    'P01.01',
    'P01.02',
    'P01.03',
    'P01',
    'P02.01',
    'P02.02',
    'P02.03',
    'P02',
    'P03.01',
    'P03.02',
    'P03.03',
    'P03',
    'P04',
    'C01',
    'C02',
    'C03',
  ],
  revisionNotes:
    'Work in Progress (S0): P01.01, P01.02, P01.0n. Shared (S1–S5): P01, P02, P03 (Suitable for Information issued at Preliminary Stage). Contract (A1–A5): C01, C02, C03.',
};

export const CORK_DOCKLANDS_SPEC = {
  name: CORK_DOCKLANDS_STANDARD_NAME,
  containers: {
    project: [
      { code: 'CDRSOS', description: 'Cork Docklands Roads, Streets and Open Spaces' },
      { code: 'DARI', description: 'DARI Project Identifier' },
    ] as StandardCodeItem[],
    phase: [
      { code: 'ZZ', description: 'Multiple Phases Apply' },
      { code: 'A', description: 'Phase A Only' },
      { code: 'B', description: 'Phase B Only' },
      { code: 'X', description: 'No element or system applies' },
    ] as StandardCodeItem[],
    element: [{ code: 'X', description: 'Not Applicable' }] as StandardCodeItem[],
    spatial: [
      { code: 'XX', description: 'Not Applicable' },
      { code: 'ZZ', description: 'Multiple Spatial Zones' },
      { code: 'MW', description: 'Marina Walk' },
      { code: 'CP', description: 'Centre Park Road' },
      { code: 'L1', description: 'Local Collector Road 1' },
      { code: 'L2', description: 'Local Collector Road 2' },
      { code: 'MQ', description: 'Marque Road' },
      { code: 'MR', description: 'Monahan Road' },
      { code: 'KC', description: 'Kennedy Park Central' },
      { code: 'MM', description: 'Marina Marshland' },
      { code: 'KS', description: 'Kennedy Park South' },
      { code: 'MP', description: 'Monahan Park' },
      { code: 'CW', description: 'Canal walk sport ground / Canal Walk Linear Park' },
      { code: 'BG', description: 'Blue-Green Route' },
      { code: 'ES', description: 'Escarpment' },
      { code: 'AC', description: 'Ardfoyle Convent Lands' },
    ] as StandardCodeItem[],
    level: [{ code: 'XXX', description: 'Not Applicable' }] as StandardCodeItem[],
    informationType: [
      { code: 'AF', description: 'Animation file (of a model)' },
      { code: 'AG', description: 'Agenda' },
      { code: 'AD', description: 'Administration Document' },
      { code: 'AS', description: 'Assessment' },
      { code: 'BQ', description: 'Bill of quantities' },
      { code: 'CA', description: 'Calculations' },
      { code: 'CE', description: 'Certificate' },
      { code: 'CR', description: 'Clash rendition' },
      { code: 'CM', description: 'Combined Model (combined multidiscipline model)' },
      { code: 'CC', description: 'Contract' },
      { code: 'CO', description: 'Correspondence' },
      { code: 'DB', description: 'Database' },
      { code: 'DR', description: 'Drawing' },
      { code: 'DT', description: 'Data Transfer' },
      { code: 'EM', description: 'Email' },
      { code: 'EX', description: 'Extract' },
      { code: 'FN', description: 'File Note' },
      { code: 'GD', description: 'Geographical Information System (GIS) dataset' },
      { code: 'HS', description: 'Health & Safety' },
      { code: 'IM', description: 'Image (excluding photographs)' },
      { code: 'IE', description: 'Information Exchange File' },
      { code: 'IV', description: 'Invoice' },
      { code: 'IS', description: 'Issue Sheet' },
      { code: 'LT', description: 'Letter' },
      { code: 'M2', description: 'Model - Two dimensional' },
      { code: 'M3', description: 'Model - Three dimensional' },
      { code: 'MI', description: 'Minutes' },
      { code: 'MO', description: 'Memo' },
      { code: 'MR', description: 'Model rendition' },
      { code: 'MS', description: 'Method statement' },
      { code: 'OM', description: 'O&M Manuals' },
      { code: 'PC', description: 'Payment Certificates' },
      { code: 'PH', description: 'Photograph' },
      { code: 'TS', description: 'Timesheet' },
      { code: 'PP', description: 'Presentation' },
      { code: 'VR', description: 'Video recording' },
      { code: 'PR', description: 'Programme' },
      { code: 'PO', description: 'Purchase order' },
      { code: 'QA', description: 'Quality assurance/Quality Control' },
      { code: 'QC', description: 'Quality control' },
      { code: 'QE', description: 'Quote' },
      { code: 'RG', description: 'Register' },
      { code: 'RP', description: 'Report' },
      { code: 'RI', description: 'Request for information' },
      { code: 'RD', description: 'Room Data Sheet' },
      { code: 'WB', description: 'Website' },
      { code: 'SA', description: 'Schedule of Accommodation' },
      { code: 'SH', description: 'Schedule or table' },
      { code: 'SW', description: 'Scope of Works' },
      { code: 'SK', description: 'Sketch' },
      { code: 'SN', description: 'Snagging list' },
      { code: 'SP', description: 'Specifications' },
      { code: 'SR', description: 'Standards' },
      { code: 'SU', description: 'Survey' },
      { code: 'TE', description: 'Template' },
      { code: 'VS', description: 'Visualization' },
    ] as StandardCodeItem[],
    originator: [
      { code: 'NOD', description: 'Nicholas O Dwyer' },
      { code: 'ARR', description: 'ARROW' },
      { code: 'COP', description: 'COPPER CONSULTING' },
      { code: 'IAC', description: 'IAC ARCHAEOLOGY' },
      { code: 'KOS', description: 'KOSMOS' },
      { code: 'RED', description: 'REDSCAPE' },
      { code: 'SYS', description: 'SYSTRA' },
      { code: 'CCIC', description: 'CORK CITY COUNCIL' },
      { code: 'TP', description: 'Third Party' },
    ] as StandardCodeItem[],
    projectRole: [
      { code: 'AR', description: 'Architecture' },
      { code: 'CE', description: 'Civil Engineering' },
      { code: 'EE', description: 'Electrical Engineering' },
      { code: 'HT', description: 'Highways and Transport Engineering' },
      { code: 'LA', description: 'Landscape Architecture' },
      { code: 'ME', description: 'Mechanical Engineering' },
      { code: 'QS', description: 'Quantity Surveying / Cost Consultancy' },
      { code: 'PM', description: 'Project Management' },
      { code: 'SE', description: 'Structural Engineering' },
      { code: 'PL', description: 'Planners (physical & environmental)' },
      { code: 'ZZ', description: 'Multiple Disciplines' },
      { code: 'OT', description: 'PP' },
      { code: 'IM', description: 'VS' },
    ] as StandardCodeItem[],
  },
  numberingStages: [
    { code: '00', description: 'All Stages' },
    { code: '01', description: 'Stage (i) - Feasibility Study and Preliminary Appraisal' },
    { code: '02', description: 'Stage (ii) A - Preliminary Design and Site Investigations' },
    { code: '03', description: 'Stage (ii) B - Design – Detailed Design' },
    { code: '04', description: 'Stage (iii) - Tender Action, Evaluation, Award' },
    { code: '05', description: 'Stage (iv) - Construction' },
    { code: '06', description: 'Stage (v) - Handover of Works' },
  ] as StandardCodeItem[],
  numberingSeries: [
    { code: '000', description: 'OS Maps, Existing Utilities' },
    { code: '100', description: 'Layouts (Plans)' },
    { code: '200', description: 'Elevations' },
    { code: '300', description: 'Sections' },
    { code: '400', description: 'Details' },
    { code: '500', description: 'Schedules' },
    { code: '600', description: 'Diagrams & Schematics' },
    { code: '700', description: '3D Views & Visuals' },
    { code: '800', description: 'Record / As-Built' },
    { code: '900', description: 'Coordination / Composite' },
  ] as StandardCodeItem[],
  purposeCodes: [
    {
      code: 'P1',
      description: 'Information',
      explanation:
        'Information container distributed to project stakeholders for the purpose of keeping stakeholders informed',
    },
    {
      code: 'P2',
      description: 'Coordination',
      explanation:
        'Information container distributed to project stakeholders for the purpose of keeping stakeholders informed',
    },
    {
      code: 'P3',
      description: 'Statutory Submission - Planning Permission',
      explanation:
        'Information container distributed to project stakeholders for the purposes of coordinating design and construction models, deliverables, and activities',
    },
    {
      code: 'P4',
      description: 'Statutory Submission - Fire Safety Certificate',
      explanation:
        'Information container related to planning regulation statutory submission activities',
    },
    {
      code: 'P5',
      description: 'Statutory Submission - Disabled Access Certificate',
      explanation:
        'Information container related to planning regulation statutory submission activities',
    },
    {
      code: 'P6',
      description: 'Statutory Submission - Building Control Compliance',
      explanation:
        'Information container related to building control statutory submission activities',
    },
    {
      code: 'P7',
      description: 'Pre-tender Submission',
      explanation: 'Information container related to pre-tender submission activities',
    },
    {
      code: 'P8',
      description: 'Tender',
      explanation: 'Information container related to tender preparation and submission activities',
    },
    {
      code: 'P9',
      description: 'Contract/Construction',
      explanation: 'Information container that is to be included as a contract document',
    },
    {
      code: 'P10',
      description: 'Handover',
      explanation: 'Information container that is to be included in handover activities',
    },
  ] as StandardCodeItem[],
  acceptanceCodes: [
    {
      code: 'S',
      description: 'Issued',
      explanation: 'Information that is issued for a particular purpose',
    },
    {
      code: 'A',
      description: 'Accepted',
      explanation: 'Accepted for a particular purpose',
    },
    {
      code: 'B',
      description: 'Accepted subject to comments',
      explanation: 'Accepted for a particular purpose subject to comments',
    },
    {
      code: 'C',
      description: 'Rejected',
      explanation: 'Rejected for a particular purpose',
    },
    {
      code: 'D',
      description: 'Acceptance not Required',
      explanation: 'Status (suitability) update not required for a particular purpose',
    },
  ] as StandardCodeItem[],
  revisionCodes: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13'],
  revisionNotes:
    "Start with '0'; exclude prefixes; exclude leading zeros; increase sequentially by one integer; and only relate to the associated information container.",
};

export function isCorkDocklandsStandard(standardName?: string): boolean {
  return String(standardName || '').trim() === CORK_DOCKLANDS_STANDARD_NAME;
}

export function isNationalAnnexStandard(standardName?: string): boolean {
  const clean = String(standardName || '').trim();
  return !clean || clean === NATIONAL_ANNEX_STANDARD_NAME;
}

export function getStandardDefaultCodeLists(
  standardName: string | undefined,
  projectCode: string
): Record<NamingKey, string[]> {
  const cleanCode = String(projectCode || '').trim().toUpperCase();

  if (isCorkDocklandsStandard(standardName)) {
    const projectCodes = Array.from(
      new Set([cleanCode, ...CORK_DOCKLANDS_SPEC.containers.project.map((c) => c.code)].filter(Boolean))
    );

    return {
      project: projectCodes,
      phase: CORK_DOCKLANDS_SPEC.containers.phase.map((c) => c.code),
      element: CORK_DOCKLANDS_SPEC.containers.element.map((c) => c.code),
      spatial: CORK_DOCKLANDS_SPEC.containers.spatial.map((c) => c.code),
      level: CORK_DOCKLANDS_SPEC.containers.level.map((c) => c.code),
      informationType: CORK_DOCKLANDS_SPEC.containers.informationType.map((c) => c.code),
      originator: CORK_DOCKLANDS_SPEC.containers.originator.map((c) => c.code),
      projectRole: CORK_DOCKLANDS_SPEC.containers.projectRole.map((c) => c.code),
      number: ['00001', '01101', '02101', '03101', '04101', '05101', '06801'],
    };
  }

  if (isNationalAnnexStandard(standardName)) {
    return {
      project: cleanCode ? [cleanCode] : ['20497'],
      phase: NATIONAL_ANNEX_SPEC.containers.functionalBreakdown.map((c) => c.code),
      element: NATIONAL_ANNEX_SPEC.containers.functionalBreakdown.map((c) => c.code),
      spatial: NATIONAL_ANNEX_SPEC.containers.spatialBreakdown.map((c) => c.code),
      level: NATIONAL_ANNEX_SPEC.containers.spatialBreakdown.map((c) => c.code),
      informationType: NATIONAL_ANNEX_SPEC.containers.form.map((c) => c.code),
      originator: NATIONAL_ANNEX_SPEC.containers.originator.map((c) => c.code),
      projectRole: NATIONAL_ANNEX_SPEC.containers.discipline.map((c) => c.code),
      number: NATIONAL_ANNEX_SPEC.numberingStages.map((s) => `${s.code}001`),
    };
  }

  return {
    project: cleanCode ? [cleanCode] : [...DEFAULT_CODES.project],
    phase: [...DEFAULT_CODES.phase],
    element: [...DEFAULT_CODES.element],
    spatial: [...DEFAULT_CODES.spatial],
    level: [...DEFAULT_CODES.level],
    informationType: [...DEFAULT_CODES.informationType],
    originator: [...DEFAULT_CODES.originator],
    projectRole: [...DEFAULT_CODES.projectRole],
    number: [...DEFAULT_CODES.number],
  };
}
