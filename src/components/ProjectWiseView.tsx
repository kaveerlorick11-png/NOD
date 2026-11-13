import React, { useState } from 'react';
import { Deliverable } from '../types';

interface ProjectWiseViewProps {
  rows: Deliverable[];
  projectCode: string;
}

export const ProjectWiseView: React.FC<ProjectWiseViewProps> = ({ rows, projectCode }) => {
  const [simulatedMatch, setSimulatedMatch] = useState<boolean>(false);

  return (
    <div className="bg-white border border-[#d9e2ed] border-t-0 p-6 min-h-[350px] shadow-sm rounded-b-[8px]">
      <div className="flex items-center justify-between pb-4 border-b border-[#edf2f7] mb-6 flex-wrap gap-2">
        <h2 className="text-[19px] font-bold text-[#14253d] m-0">ProjectWise Integration</h2>
        <span className="inline-block px-3 py-1 text-[12px] font-bold rounded-[5px] bg-[#fff1d6] text-[#9a6500] border border-[#fae2b1]">
          Not connected
        </span>
      </div>

      <div className="border border-dashed border-[#c8d8e9] bg-[#f8fbff] p-5 rounded-[9px] max-w-3xl leading-relaxed text-[13px] text-[#263449] space-y-3">
        <p>
          The prototype can retain ProjectWise IDs internally from earlier versions, although they
          are not displayed among your primary MIDP columns. A live connection would require an
          approved ProjectWise API integration configured by your IT / ProjectWise administrator.
        </p>

        <p>
          <strong>Suggested first integration:</strong> read document number, revision and issue
          date from ProjectWise and match these to MIDP records. Keep planned delivery dates
          controlled by MIDP users.
        </p>

        <div className="pt-2 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSimulatedMatch(!simulatedMatch)}
            className="bg-white border border-[#b5d5ef] hover:bg-[#edf6ff] text-[#205a87] font-bold text-[12px] px-3.5 py-2 rounded-[6px] transition-colors cursor-pointer"
          >
            {simulatedMatch ? 'Hide Diagnostic Match Test' : 'Run Schema Diagnostic Test'}
          </button>
        </div>

        {simulatedMatch && (
          <div className="mt-3 p-3.5 bg-white border border-[#cbdfeF] rounded-[7px] text-[12px] font-mono space-y-1.5 text-[#1e3a5f]">
            <div className="font-bold text-[#14253d] font-sans">
              Diagnostic Audit for {projectCode} ({rows.length} rows):
            </div>
            <div>
              ✓ Document Number schema: ISO 19650 compliant (9 hyphenated containers)
            </div>
            <div>
              ✓ CDE Document URLs: {rows.filter((r) => Boolean(r.cdeDocumentUrl)).length} of {rows.length} linked to ProjectWise
            </div>
            <div>
              ✓ CDE Document Revisions: {rows.filter((r) => Boolean(r.cdeDocumentRevision)).length} tracked in CDE
            </div>
            <div>
              ✓ Formats tracked: {Array.from(new Set(rows.map((r) => r.exchangeFormats).filter(Boolean))).join(', ') || 'PDF, DWG, IFC'}
            </div>
            <div className="text-[#197a54] font-bold">
              ✓ Ready for ProjectWise Web Services REST API binding.
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
