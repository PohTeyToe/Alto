export interface Todo {
  id: string;
  text: string;
  done: boolean;
}

const KEY = "todos";

export async function loadTodos(): Promise<Todo[]> {
  const saved = localStorage.getItem(KEY);
  if (saved) return JSON.parse(saved) as Todo[];
  const res = await fetch("/todos.json");
  if (!res.ok) throw new Error(`todos.json: ${res.status}`);
  return (await res.json()) as Todo[];
}

export function saveTodos(todos: Todo[]) {
  localStorage.setItem(KEY, JSON.stringify(todos));
}
