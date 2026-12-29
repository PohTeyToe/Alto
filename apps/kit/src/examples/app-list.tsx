import { LogoList } from "alto-ui/kit";
import calendar from "../../../calendar/public/icon.svg";
import canvas from "../../../canvas/public/icon.svg";
import chat from "../../../chat/public/icon.svg";
import community from "../../../community/public/icon.svg";
import design from "../../../design/public/icon.svg";
import docs from "../../../docs/public/icon.svg";
import draw from "../../../draw/public/icon.svg";
import images from "../../../images/public/icon.svg";
import mail from "../../../mail/public/icon.svg";
import pages from "../../../pages/public/icon.svg";
import registry from "../../../registry/public/icon.svg";
import sheets from "../../../sheets/public/icon.svg";
import slides from "../../../slides/public/icon.svg";
import stickies from "../../../stickies/public/icon.svg";

export default function Apps() {
  return (
    <div style={{ width: "min(420px, 100%)" }}>
      <LogoList
        label="Apps"
        items={[
          { title: "Canvas", picture: canvas, about: "Boards" },
          { title: "Pages", picture: pages, about: "Writing" },
          { title: "Images", picture: images, about: "Pictures" },
          { title: "Slides", picture: slides, about: "Decks" },
          { title: "Design", picture: design, about: "Interfaces" },
          { title: "Registry", picture: registry, about: "Components" },
          { title: "Docs", picture: docs, about: "Documents" },
          { title: "Sheets", picture: sheets, about: "Spreadsheets" },
          { title: "Draw", picture: draw, about: "Whiteboards" },
          { title: "Stickies", picture: stickies, about: "Notes" },
          { title: "Calendar", picture: calendar, about: "Events" },
          { title: "Mail", picture: mail, about: "Gmail" },
          { title: "Community", picture: community, about: "Channels" },
          { title: "Chat", picture: chat, about: "Questions" },
        ]}
      />
    </div>
  );
}
