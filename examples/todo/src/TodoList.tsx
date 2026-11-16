import { useEffect, useState, type FormEvent } from "react";
import { loadTodos, saveTodos, type Todo } from "./todos";

export function TodoList() {
  const [todos, setTodos] = useState<Todo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");

  useEffect(() => {
    loadTodos().then(setTodos, (e: Error) => setError(e.message));
  }, []);

  function update(next: Todo[]) {
    setTodos(next);
    saveTodos(next);
  }

  function add(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || !todos) return;
    update([...todos, { id: crypto.randomUUID(), text: text.trim(), done: false }]);
    setText("");
  }

  if (error) return <p className="error">{error}</p>;
  if (!todos) return <p className="muted">Loading…</p>;

  return (
    <>
      <form onSubmit={add}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a todo"
          aria-label="New todo"
        />
        <button type="submit">Add</button>
      </form>
      <ul>
        {todos.map((t) => (
          <li key={t.id}>
            <label>
              <input
                type="checkbox"
                checked={t.done}
                onChange={() =>
                  update(
                    todos.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)),
                  )
                }
              />
              <span className={t.done ? "done" : undefined}>{t.text}</span>
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}
