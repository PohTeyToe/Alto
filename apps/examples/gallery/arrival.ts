// Back, Forward and a reload return to where the page was left. Every page here is drawn by the address's #hash.
import { keepPlaces } from "alto-ui/places";

keepPlaces({ key: "examples:places", page: () => location.hash });
export { goToPlace } from "alto-ui/places";
