import React from 'react';
export type AdminApproval={operatorName:string;approvalReference:string};
export function AdminApprovalFields({value,onChange,disabled=false}:{value:AdminApproval;disabled?:boolean;onChange:(v:AdminApproval)=>void}){
 return <div role="group" aria-label="Administrator approval evidence" className="form-grid admin-approval-fields"><p>Administrator approval evidence</p><label>Recorded operator<input required disabled={disabled} aria-label="Recorded operator" maxLength={100} value={value.operatorName} onChange={e=>onChange({...value,operatorName:e.target.value})}/></label><label>Approval reference<input required disabled={disabled} aria-label="Approval reference" maxLength={200} value={value.approvalReference} onChange={e=>onChange({...value,approvalReference:e.target.value})}/></label><small>Self-declared local administrator evidence, not authenticated identity. Do not enter credentials.</small></div>;
}
