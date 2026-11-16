export default function About() {
  return (
    <>
      <h1>About</h1>
      <p>A small todo app, shipped as a Web Bundle and run by appOS.</p>
      <p className="muted">Origin: {location.origin}</p>
    </>
  );
}
