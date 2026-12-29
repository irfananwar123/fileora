import HeroCssScene from "./HeroCssScene";

/**
 * Home hero visual. Deliberately CSS-only: the WebGL document scene pulled in
 * ~1 MB of three.js after first paint, which made desktop loads feel sluggish.
 * The CSS scene renders on the server, needs zero JavaScript and still gives
 * the hero a rich 3D document-stage look on every device.
 */
export default function HeroFloatingDocsClient() {
  return <HeroCssScene />;
}
