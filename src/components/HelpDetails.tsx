import React from 'react';

export const HelpDetails: React.FC = () => {
  return (
    <details className="bg-[#edf6ff] border border-[#c9dff5] text-[#2a526e] rounded-[7px] p-2.5 px-3.5 mb-4 text-[12px] leading-relaxed group">
      <summary className="cursor-pointer font-bold select-none text-[#1b4363] hover:text-[#14253d] flex items-center justify-between">
        <span>How do I collaborate in the MIDP / TIDP Register?</span>
        <span className="text-[10px] text-[#4b7b9f] group-open:rotate-180 transition-transform">
          ▼
        </span>
      </summary>
      <div className="mt-2 text-[#263449]">
        <p className="my-1">
          <strong>Real-Time Worksharing:</strong> select a project, click any editable cell, and
          type or choose a dropdown value. Changes sync automatically with your workspace server
          (and any custom cloud server you connect) while recording verified audit history under
          your active account.
        </p>
        <p className="my-1">
          Use <strong>Manage Naming Dropdowns</strong> in Settings to customize approved ISO 19650
          naming codes for the project, or <strong>+ Generate Document Number</strong> to select all
          nine containers in one popup.
        </p>
        <p className="my-1">
          Administrators can provision new projects and manage collaborator permissions under{' '}
          <strong>Settings → Add / Remove Users &amp; Permissions</strong>. Export CSV or Excel at
          any time for client submissions.
        </p>
      </div>
    </details>
  );
};
