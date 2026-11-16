import { lazy, Suspense } from "react";
import { NavLink, Route, Routes } from "react-router";
import { TodoList } from "./TodoList";

// A separate chunk, loaded with a dynamic ES module import.
const About = lazy(() => import("./About"));

export function App() {
  return (
    <div className="app">
      <nav>
        <NavLink to="/" end>
          Todos
        </NavLink>
        <NavLink to="/about">About</NavLink>
      </nav>
      <Suspense fallback={<p className="muted">Loading…</p>}>
        <Routes>
          <Route index element={<TodoList />} />
          <Route path="about" element={<About />} />
          <Route path="*" element={<p>Not found</p>} />
        </Routes>
      </Suspense>
    </div>
  );
}
