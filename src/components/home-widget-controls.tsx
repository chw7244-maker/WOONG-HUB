const widgetLabels = {
  weather: '날씨',
  calendar: '일정',
  todos: '할 일',
  watch: '작품',
  football: '프리미어리그',
  news: '오디오·음악 소식 (PC)',
};

export default function HomeWidgetControls({ visible, onToggle }: {
  visible: (id: string) => boolean;
  onToggle: (id: string, enabled: boolean) => void;
}) {
  return <div className="home-widget-controls">
    <div className="widget-toggles">
      {Object.entries(widgetLabels).map(([id, label]) => <label key={id} className="toggle-row">
        <span>{label}</span>
        <input type="checkbox" checked={visible(id)} onChange={event => onToggle(id, event.target.checked)}/>
        <span className="toggle-switch"/>
      </label>)}
    </div>
  </div>;
}
