import { GridViewIcon, Image01Icon, Note01Icon, Share03Icon, TextIcon } from "@hugeicons/core-free-icons";
import { Icon, IconButton } from "appos-ui/kit";

export default function Bar() {
  return (
    <header className="bar">
      <div className="bar-side">
        <h1 className="pill is-words">
          <Icon name={Note01Icon} />
          <span>Plan</span>
        </h1>
        <div className="pill">
          <IconButton icon={TextIcon} label="Insert text" />
          <IconButton icon={Image01Icon} label="Insert image" />
        </div>
      </div>
      <div className="bar-side">
        <div className="pill">
          <IconButton icon={GridViewIcon} label="Grid" />
        </div>
        <button type="button" className="pill is-words">
          <Icon name={Share03Icon} />
          Share
        </button>
      </div>
    </header>
  );
}
