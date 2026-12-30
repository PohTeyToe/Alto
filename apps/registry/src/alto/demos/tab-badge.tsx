import { alto } from "@alto-os/sdk";
import { NumberField } from "alto-ui/kit";
import { useEffect, useState } from "react";

export default function TabBadge() {
  const [count, setCount] = useState(0);
  useEffect(() => alto.setBadge(count), [count]);
  useEffect(() => () => alto.setBadge(0), []);
  return (
    <div className="demo is-centered">
      <NumberField label="Count on the tab" value={count} min={0} max={99} onChange={setCount} />
      <p>{count ? "Look at this app’s tab." : "No badge."}</p>
    </div>
  );
}
