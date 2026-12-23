import {useState} from 'react';
import {CalendarDays} from 'lucide-react';
import {AdminButton,AdminDateField,AdminInput,AdminNativeSelect} from './ui/admin-form.jsx';
import {ChevronDown} from './ui/icons.jsx';
import {recordStyles as ui} from './AdminRecordLayout.jsx';
import {checkReportScope,defaultReportScope,reportStatuses,reportModes,reportLabel} from '../utils/adminReportScope.js';

export function ScopeCaption({scope}){
  return <span data-report-scope>{reportLabel(reportStatuses,scope.status||'')} · {reportLabel(reportModes,scope.mode||'')}{scope.query?' · Sesi: '+scope.query:''}</span>;
}
export default function AdminReportFilters({scope,onApply,now,prefix='report',openByDefault=false}){
  const [draft,setDraft]=useState(scope),[error,setError]=useState('');
  const today=defaultReportScope(now).to;
  const change=(key,value)=>{setDraft(p=>({...p,[key]:value}));if(error)setError('');};
  const child=(label,key,options)=><label className="grid min-w-0 gap-1 text-sm font-medium">
    <span>{label}</span><AdminNativeSelect aria-label={label} value={draft[key]||''} onChange={e=>change(key,e.target.value)}>{options.map(([id,name])=><option value={id} key={id}>{name}</option>)}</AdminNativeSelect></label>;
  return <details className="group home-range" {...(openByDefault?{open:true}:{})}>
    <summary><CalendarDays size={16} aria-hidden="true"/> {prefix==='overview'?'Filter periode dan sesi':'Filter laporan'} <ChevronDown aria-hidden="true" className="size-3 group-open:rotate-180"/></summary>
    <form className="grid min-w-0 gap-3 pb-3 pt-2" noValidate aria-label={prefix==='overview'?'Filter analitik booth':'Filter laporan pembayaran'} onSubmit={e=>{
      e.preventDefault();const problem=checkReportScope(draft,now);setError(problem);if(!problem)onApply({...draft,query:(draft.query||'').trim()});
    }}>
      <div className="grid min-w-0 gap-2 min-[450px]:grid-cols-2">
        {[['from','Tanggal mulai (WIB)'],['to','Tanggal selesai (WIB)']].map(([key,label])=><div key={key} className="grid min-w-0 gap-1 text-sm font-medium">
          <label htmlFor={prefix+'-'+key}>{label}</label><AdminDateField id={prefix+'-'+key} name={key} aria-label={label} required max={today} value={draft[key]} onChange={value=>change(key,value)} aria-describedby={prefix+'-date-format'+(error?' '+prefix+'-filter-error':'')}/>
        </div>)}
        {child('Status pembayaran','status',reportStatuses)}{child('Mode pembayaran','mode',reportModes)}
      </div>
      <label className="grid gap-1 text-sm font-medium">Cari ID atau kode sesi<AdminInput type="search" value={draft.query||''} maxLength={80} onChange={e=>change('query',e.target.value)}/></label>
      <div className="flex flex-wrap gap-2"><AdminButton type="submit" variant="outline" className="min-h-11">Terapkan filter</AdminButton>
        <AdminButton type="button" variant="ghost" className="min-h-11" onClick={()=>{const defaults=defaultReportScope(now);setDraft(defaults);onApply(defaults);setError('');}}>Reset 28 hari</AdminButton></div>
      <p id={prefix+'-date-format'} className={ui.hint}>Tulis DD/MM/YYYY atau pilih tanggal dari kalender.</p>
      {error&&<p id={prefix+'-filter-error'} role="alert" className="text-sm text-admin-destructive">{error}</p>}
      <p className={ui.hint}>Tanggal memakai WIB. Status dan mode menyaring pembayaran, bukan jumlah sesi. Filter proyek belum tersedia karena catatan sesi tidak menyimpan proyek.</p>
    </form>
  </details>;
}
