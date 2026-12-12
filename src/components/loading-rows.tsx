/** Keep one readable status for assistive technology, regardless of row count. */
export default function LoadingRows({label, rows = 3, artwork = false}: {
  label: string;
  rows?: number;
  artwork?: boolean;
}) {
  return <div className="hub-loading" role="status">
    <span>{label}</span>
    <div aria-hidden="true" className={artwork ? 'hub-placeholders with-art' : 'hub-placeholders'}>
      {Array.from({length: rows}, (_, index) => <div key={index}>{artwork && <i />}</div>)}
    </div>
  </div>;
}
