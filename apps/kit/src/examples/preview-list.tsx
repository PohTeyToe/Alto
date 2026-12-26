import { PreviewList } from "alto-ui/kit";
import { useState } from "react";
import blossom from "./flowers/blossom.jpg";
import blue from "./flowers/blue.jpg";
import hydrangea from "./flowers/hydrangea.jpg";
import coffee from "./places/coffee.jpg";
import park from "./places/park.jpg";
import rooftops from "./places/rooftops.jpg";

const LOOKS = [
  { value: "blossom", label: "Blossom", image: blossom, isNew: true },
  { value: "blue", label: "Blue wall", image: blue },
  { value: "coffee", label: "Coffee", image: coffee, isNew: true },
  { value: "hydrangea", label: "Hydrangea", image: hydrangea },
  { value: "park", label: "Park", image: park },
  { value: "rooftops", label: "Rooftops", image: rooftops },
];

export default function Covers() {
  const [look, setLook] = useState("blossom");
  return (
    <div style={{ width: "min(320px, 100%)" }}>
      <PreviewList label="Covers" value={look} items={LOOKS} onChange={setLook} />
    </div>
  );
}
