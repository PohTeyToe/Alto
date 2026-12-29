import { LogoList } from "alto-ui/kit";
import { CalendarMark, CanvasMark, ChatMark, CommunityMark, DesignMark, ImagesMark, LibraryMark, MailMark, PagesMark, RiffMark, SlidesMark, StickiesMark } from "alto-ui/kit/app-marks";

export default function Apps() {
  return (
    <div style={{ width: "min(420px, 100%)" }}>
      <LogoList
        bare
        label="Apps"
        items={[
          { title: "Canvas", icon: CanvasMark, about: "Boards" },
          { title: "Pages", icon: PagesMark, about: "Writing" },
          { title: "Images", icon: ImagesMark, about: "Pictures" },
          { title: "Slides", icon: SlidesMark, about: "Decks" },
          { title: "Design", icon: DesignMark, about: "Interfaces" },
          { title: "Mail", icon: MailMark, about: "Gmail" },
          { title: "Calendar", icon: CalendarMark, about: "Events" },
          { title: "Stickies", icon: StickiesMark, about: "Notes" },
          { title: "Community", icon: CommunityMark, about: "Channels" },
          { title: "Chat", icon: ChatMark, about: "Questions" },
          { title: "Library", icon: LibraryMark, about: "Files" },
          { title: "Riff", icon: RiffMark, about: "Voice" },
        ]}
      />
    </div>
  );
}
