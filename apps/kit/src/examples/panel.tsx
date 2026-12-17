import { ChoiceField, Panel, Switch } from "appos-ui/kit";
import { useState } from "react";

export default function PanelExample() {
  const [open, setOpen] = useState(true);
  const [day, setDay] = useState("sat");
  const [booked, setBooked] = useState(false);
  if (!open) return <button type="button" className="outline-btn" onClick={() => setOpen(true)}>Open the panel</button>;
  return (
    <Panel name="Plan" top={48} onClose={() => setOpen(false)}>
      <section className="panel-part">
        <div className="panel-named">
          <span>What</span>
          <label className="field">
            <input aria-label="What" defaultValue="Dinner at eight" />
          </label>
        </div>
        <div className="panel-named">
          <span>Day</span>
          <ChoiceField label="Day" value={day} onChange={setDay} options={[{ value: "sat", label: "Saturday" }, { value: "sun", label: "Sunday" }]} />
        </div>
        <label className="panel-switch">
          Booked
          <Switch label="Booked" on={booked} onChange={setBooked} />
        </label>
      </section>
    </Panel>
  );
}
