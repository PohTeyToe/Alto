import { useState } from "react";
import { Calendar } from "alto-ui/kit/calendar";

export default function PickADay() {
  const [day, setDay] = useState("2026-12-16");
  return <Calendar value={day} onChange={setDay} />;
}
