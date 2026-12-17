import { TextAlignCenterIcon, TextAlignLeft01Icon, TextAlignRight01Icon } from "@hugeicons/core-free-icons";
import { ChoiceField, Segments, Switch } from "appos-ui/kit";
import { useState } from "react";

export default function Choices() {
  const [align, setAlign] = useState("left");
  const [who, setWho] = useState("ana");
  const [booked, setBooked] = useState(true);
  return (
    <div style={{ display: "grid", gap: 12, width: 232 }}>
      <Segments
        label="Align"
        value={align}
        onChange={setAlign}
        options={[
          { value: "left", label: "Left", icon: TextAlignLeft01Icon },
          { value: "center", label: "Center", icon: TextAlignCenterIcon },
          { value: "right", label: "Right", icon: TextAlignRight01Icon },
        ]}
      />
      <ChoiceField label="Who" value={who} onChange={setWho} options={[{ value: "ana", label: "Ana Sousa" }, { value: "ben", label: "Ben Okafor" }]} />
      <label className="panel-switch">
        Booked
        <Switch label="Booked" on={booked} onChange={setBooked} />
      </label>
    </div>
  );
}
