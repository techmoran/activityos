'use client';

import {Search} from 'lucide-react';
import React, {useState} from 'react';
import {BillingMessages, field, formValues, person, useBillingAction, writeBilling} from './billing-common';

type Person = {id: string; firstName: string; lastName: string};
export type FamilyAccount = {id: string; name: string; responsibleId: string; students: {studentId: string}[]; viewers: {guardianId: string}[]};
export type FamilyAccounts = {accounts: FamilyAccount[]; students: Person[]; guardians: (Person & {links: {studentId: string}[]})[]};

export function BillingAccounts({directory, student, reload}: {directory: FamilyAccounts; student?: string; reload: () => void}) {
  const [edit, setEdit] = useState<FamilyAccount | null | undefined>();
  const [query, setQuery] = useState('');
  const filtered = directory.accounts.filter(account =>
    (!student || account.students.some(item => item.studentId === student)) &&
    [account.name, ...directory.students.filter(item => account.students.some(row => row.studentId === item.id)).map(person)].join(' ').toLowerCase().includes(query.toLowerCase()));
  return <>
    <section className="panel">
      <div className="table-toolbar">
        <label className="search-box"><Search size={15}/><input aria-label="Find a family or student" placeholder="Search family or student" type="search" value={query} onChange={event => setQuery(event.target.value)}/></label>
        <button className="primary-button" onClick={() => setEdit(null)}>Add billing account</button>
      </div>
      <div className="student-table-wrap"><table className="student-table" aria-label="Billing accounts">
        <thead><tr><th>Family</th><th>Students</th><th>Billing viewers</th><th>Actions</th></tr></thead>
        <tbody>{filtered.map(account => <tr key={account.id}><td><strong>{account.name}</strong></td>
          <td>{directory.students.filter(item => account.students.some(row => row.studentId === item.id)).map(person).join(', ')}</td>
          <td>{account.viewers.length}</td><td><button className="secondary-button" onClick={() => setEdit(account)}>Edit billing account</button></td>
        </tr>)}
        {!filtered.length && <tr><td className="table-empty" colSpan={4}>No matching billing accounts.</td></tr>}</tbody>
      </table></div>
    </section>
    {edit !== undefined && <section className="panel absence-panel"><AccountForm key={edit?.id ?? 'new'} directory={directory} edit={edit} student={student}
      onClose={() => setEdit(undefined)} onSaved={() => {setEdit(undefined); reload();}}/></section>}
  </>;
}

function AccountForm({directory, edit, student, onSaved, onClose}: {directory: FamilyAccounts; edit: FamilyAccount | null;
  student?: string; onSaved: () => void; onClose: () => void}) {
  const action = useBillingAction();
  const [selected, setSelected] = useState(edit?.students.map(row => row.studentId) ?? (student ? [student] : []));
  const [viewers, setViewers] = useState(edit?.viewers.map(row => row.guardianId) ?? []);
  const [responsible, setResponsible] = useState(edit?.responsibleId ?? '');
  const available = directory.students.filter(item => !directory.accounts.some(account =>
    account.id !== edit?.id && account.students.some(row => row.studentId === item.id)));
  const linked = directory.guardians.filter(guardian => guardian.links.some(link => selected.includes(link.studentId)));
  return <form className="management-form billing-form billing-account-form" onSubmit={event => {
    const form = formValues(event);
    void action.run(async () => {
      await writeBilling('/accounts' + (edit ? '/' + edit.id : ''), edit ? 'PUT' : 'POST', {
        name: field(form, 'name'), studentIds: selected, responsibleId: responsible,
        viewerIds: linked.filter(person => viewers.includes(person.id)).map(person => person.id)
      }); onSaved();
    });
  }}>
    <h3>{edit ? 'Edit billing account' : 'New billing account'}</h3>
    <BillingMessages error={action.error}/>
    <label>Account name<input name="name" maxLength={120} required defaultValue={edit?.name}/></label>
    <fieldset><legend>Students</legend><div className="billing-options">{available.map(item =>
      <label className="scheduling-checkbox" key={item.id}><input type="checkbox" checked={selected.includes(item.id)}
        onChange={() => setSelected(current => current.includes(item.id) ? current.filter(id => id !== item.id) : [...current, item.id])}/> {person(item)}</label>)}
      {!available.length && <p>All students already belong to accounts.</p>}</div></fieldset>
    {!linked.length && selected.length > 0 && <p>Link a guardian to a selected student in Families before saving.</p>}
    <label>Financially responsible guardian<select disabled={!linked.length} value={linked.some(item => item.id === responsible) ? responsible : ''} onChange={event => setResponsible(event.target.value)} required>
      <option value="">{linked.length ? 'Choose a linked guardian' : 'No linked guardians available'}</option>{linked.map(item => <option key={item.id} value={item.id}>{person(item)}</option>)}
    </select></label>
    <fieldset><legend>Authorized billing viewers</legend><div className="billing-options">{linked.map(item => <label className="scheduling-checkbox" key={item.id}>
      <input type="checkbox" checked={viewers.includes(item.id)} onChange={() => setViewers(current => current.includes(item.id) ? current.filter(id => id !== item.id) : [...current, item.id])}/> {person(item)}
    </label>)}{!linked.length && <p>Select students with linked guardians.</p>}</div></fieldset>
    <div className="billing-actions"><button className="primary-button" disabled={action.busy || !linked.some(guardian => guardian.id === responsible)}>Save billing account</button>
      <button type="button" className="secondary-button" onClick={onClose}>Cancel</button></div>
  </form>;
}
