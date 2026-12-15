// The apply page as applicants will see it, shown before the role exists. Only public fields are passed on.
import { useEffect, useRef } from 'react';
import Apply from './Apply.jsx';

export default function RolePreview({ values, companyName, close }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  const role = {
    title: values.title?.trim() || '(no job title yet)',
    company: values.publicName || values.onBehalfOf || companyName,
    description: values.description || '',
    location: values.locations || '',
    workMode: values.workMode || '',
    screeningQuestion: values.screeningQuestion || '',
    faq: [],
  };
  return (
    <dialog ref={dialog} className="preview" onClose={close}>
      <div className="preview-top">
        <div><b>Preview</b><div className="hint">What applicants will see. Salary and scoring rules stay private.</div></div>
        <button type="button" onClick={() => dialog.current.close()}>Close preview</button>
      </div>
      <Apply preview={role} />
    </dialog>
  );
}
