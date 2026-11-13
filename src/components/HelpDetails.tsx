import React from 'react';

export const HelpDetails: React.FC = () => {
  return (
    <>
      <details className="bg-[#edf6ff] border border-[#c9dff5] text-[#2a526e] rounded-[7px] p-2.5 px-3.5 mb-3 text-[12px] leading-relaxed group">
        <summary className="cursor-pointer font-bold select-none text-[#1b4363] hover:text-[#14253d] flex items-center justify-between">
          <span>How do I edit the webpage?</span>
          <span className="text-[10px] text-[#4b7b9f] group-open:rotate-180 transition-transform">
            ▼
          </span>
        </summary>
        <div className="mt-2 text-[#263449]">
          <p className="my-1">
            <strong>Edit the MIDP:</strong> select a project, click a cell and type. Press Tab
            to move to the next cell. Changes are automatically saved in this browser. Click{' '}
            <strong>+ Add Deliverable</strong> for more rows. Select the nine naming containers
            from dropdown lists; <strong>DOCUMENT NUMBER</strong> builds automatically.
          </p>
          <p className="my-1">
            Use <strong>Manage Naming Dropdowns</strong> to add or remove codes for this project, or{' '}
            <strong>Build No.</strong> to select all nine codes in one popup. Purpose Code,
            Acceptance Code and Revision are stored separately. Use dropdown cells for Type, Status,
            Workstage and Task Team.
          </p>
          <p className="my-1">
            Use <strong>+ New Project</strong> to create another independent MIDP, or{' '}
            <strong>Rename / Edit Project</strong> to change its name and code. Export CSV as a
            backup or to edit in Excel and reimport.
          </p>
          <p className="mt-1.5 text-[#516b84] font-medium text-[11px]">
            <strong>Important:</strong> each browser has its own local data; opening an updated HTML
            copy does not automatically transfer data between browsers.
          </p>
        </div>
      </details>

      <div className="text-[12px] text-[#855400] bg-[#fff8e7] border border-[#f2dca6] p-2.5 px-3.5 rounded-[7px] mb-4 flex items-center gap-2">
        <span className="text-[14px]">ℹ</span>
        <span>
          Prototype: edits are automatically saved <strong>in this browser only</strong>. This app
          retains local storage for offline use. Use <strong>Export CSV</strong> for backups and
          migration before clearing browser cache.
        </span>
      </div>
    </>
  );
};
