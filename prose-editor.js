/**
 * Tobi Lawson — Prose editor.
 *
 * A visual editor for `prose` fields. You see bold text, real links, pictures
 * and players while you type; you never see markup.
 *
 * What is stored is still plain text. The editable surface is serialised back
 * to the same markup `renderProse` reads, and that markup is what goes into
 * the content document. This matters: the Supabase anonymous key ships in the
 * page source and has to be able to write, so if the document held author HTML
 * anyone who viewed source could inject a script into every page. Text in,
 * escaped markup out, keeps that shut while the editing feels direct.
 */

import { esc, escUrl, embedFor, renderProse, renderInline } from "/content-store.js?v=3.30.0";

const TICK = String.fromCharCode(96);
const FENCE = TICK + TICK + TICK;

// ---------------------------------------------------------------------------
// Serialising the editable surface back to markup
// ---------------------------------------------------------------------------

/** Inline content of an element: links, bold, italic, code, line breaks. */
function inlineOf(node) {
  let out = "";
  node.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      out += child.nodeValue;
      return;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) return;

    const tag = child.tagName;

    // A margin note: its number and button are display only; the note's own
    // text goes back as ^[…].
    if (child.classList.contains("sidenote-mark") || child.classList.contains("sidenote-num")) return;
    if (child.classList.contains("sidenote")) {
      const note = inlineOf(child).trim();
      if (note) out += "^[" + note + "]";
      return;
    }

    const inner = inlineOf(child);

    if (tag === "BR") { out += "\n"; return; }
    if (!inner.trim() && tag !== "IMG") { return; }

    switch (tag) {
      case "SUP": case "SUB": case "U": case "S": case "STRIKE": case "MARK":
        out += "{" + (tag==="STRIKE"?"s":tag.toLowerCase()) + ":" + inner + "}";
        break;
      case "A": {
        const href = child.getAttribute("href") || "";
        out += href ? "[" + inner + "](" + href + ")" : inner;
        break;
      }
      case "STRONG":
      case "B":
        out += "**" + inner + "**";
        break;
      case "EM":
      case "I":
        out += "*" + inner + "*";
        break;
      case "CODE":
        out += TICK + inner + TICK;
        break;
      default:
        out += inner;
    }
  });
  return out;
}

/** One top-level node becomes one markup block. */
function blockOf(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const t = node.nodeValue.trim();
    return t ? t : "";
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";

  const tag = node.tagName;

  if (tag === "H1" || tag === "H2") return "## " + inlineOf(node).trim();
  if (tag === "H3" || tag === "H4") return "### " + inlineOf(node).trim();
  if (tag === "HR") return "---";

  if (tag === "BLOCKQUOTE") {
    return inlineOf(node).trim().split("\n").map((l) => "> " + l).join("\n");
  }

  if (tag === "UL" || tag === "OL") {
    const items = [...node.children].filter((li) => li.tagName === "LI");
    return items.map((li, i) => (tag === "UL" ? "- " : (i + 1) + ". ") + inlineOf(li).trim()).join("\n");
  }

  if (tag === "PRE") {
    return FENCE + "\n" + (node.textContent || "").replace(/\n$/, "") + "\n" + FENCE;
  }

  if(tag==="AUDIO")return "@audio("+node.getAttribute("src")+")";
  if(tag==="TABLE"||node.classList.contains("prose-table")){
    const rows=[...node.querySelectorAll("tr")].map(r=>[...r.children].map(c=>inlineOf(c).trim().replaceAll("|","¦").replaceAll("\n"," ")));
    if(!rows.length)return "";
    rows.splice(1,0,rows[0].map(()=>"---"));
    return rows.map(r=>"| "+r.join(" | ")+" |").join("\n");
  }
  if (tag === "FIGURE") {
    const img = node.querySelector("img");
    if (!img) return "";
    const cap = node.querySelector("figcaption");
    const caption = cap && cap.textContent.trim() ? ' "' + cap.textContent.trim().replace(/"/g, "") + '"' : "";
    return "![" + (img.getAttribute("alt") || "") + "](" + (img.getAttribute("src") || "") + caption + ")";
  }

  if (node.classList && node.classList.contains("prose-embed")) {
    const url = node.getAttribute("data-video") || "";
    return url ? "@video(" + url + ")" : "";
  }

  if (tag === "IMG") {
    return "![" + (node.getAttribute("alt") || "") + "](" + (node.getAttribute("src") || "") + ")";
  }

  // A bare div is what some browsers produce for a new line. If it holds
  // block children, recurse; otherwise treat it as a paragraph.
  if (tag === "DIV" && [...node.children].some((c) => /^(P|H\d|UL|OL|BLOCKQUOTE|FIGURE|PRE|HR)$/.test(c.tagName))) {
    return [...node.childNodes].map(blockOf).filter(Boolean).join("\n\n");
  }

  const text = inlineOf(node).trim();
  return text;
}

/** The whole surface, as the plain text that goes into the document. */
export function serialize(root) {
  return [...root.childNodes]
    .map(blockOf)
    .filter((b) => b !== "")
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------------

const TOOLS = [
  {id:"undo",label:"↶",title:"Undo"},
  {id:"redo",label:"↷",title:"Redo"},
  {id:"p",label:"¶",title:"Paragraph"},
  {id:"underline",label:"U",title:"Underline"},
  {id:"strikeThrough",label:"S",title:"Strike through"},
  {id:"superscript",label:"x²",title:"Superscript"},
  {id:"subscript",label:"x₂",title:"Subscript"},
  {id:"mark",label:"Highlight",title:"Highlight selection"},
  {id:"code",label:"Code",title:"Inline code"},
  {id:"ps",label:"P.S.",title:"Append a postscript"},
  { id: "h2",      label: "H2",      title: "Subheading" },
  { id: "h3",      label: "H3",      title: "Minor subheading" },
  { id: "bold",    label: "B",       title: "Bold (Cmd/Ctrl+B)" },
  { id: "italic",  label: "I",       title: "Italic (Cmd/Ctrl+I)" },
  { id: "link",    label: "Link",    title: "Link (Cmd/Ctrl+K)" },
  { id: "unlink",  label: "Unlink",  title: "Remove link" },
  { id: "quote",   label: "Quote",   title: "Pull quote" },
  { id: "note",    label: "Note",    title: "Margin note after the cursor" },
  { id: "ul",      label: "List",    title: "Bulleted list" },
  { id: "ol",      label: "1.",      title: "Numbered list" },
  { id: "image",   label: "Image",   title: "Insert a picture by path or URL" },
  { id: "video",   label: "Video",   title: "Insert a YouTube or Vimeo player" },
  { id:"audio",label:"Audio",title:"Insert an HTTPS audio file" },
  { id:"table",label:"Table",title:"Insert a table from spreadsheet cells" },
  { id: "rule",    label: "Divider", title: "Divider" },
  { id: "clear",   label: "Clear",   title: "Strip formatting from the selection" }
];

export function proseEditorMarkup(id, field, value, req) {
  const tools = TOOLS.map((t) =>
    `<button type="button" class="prose-tool" data-tool="${t.id}" data-for="${id}" title="${esc(t.title)}">${esc(t.label)}</button>`
  ).join("");

  return `
    <div class="prose-editor" data-prose-root="${id}">
      <div class="prose-toolbar">
        ${tools}
        <button type="button" class="prose-tool" data-focus aria-pressed="false">Focus</button>
        <button type="button" class="prose-tool" data-preview>Preview</button>
        <span class="prose-toolbar-gap"></span>
        <button type="button" class="prose-tool prose-tool-source" data-source-for="${id}" aria-pressed="false">Source</button>
      </div>

      <div class="editor-meta" aria-live="off"></div>
      <div class="prose-surface article-body" contenteditable="true" spellcheck="true"
           data-prose-surface="${id}" role="textbox" aria-multiline="true"
           aria-label="${esc(field.label)}"></div>

      <textarea id="${id}" class="prose-source-input" rows="${field.rows || 10}"
                data-field="${esc(field.key)}"${req} style="display: none;">${esc(value)}</textarea>

      <div class="prose-linkbar" data-linkbar-for="${id}" style="display: none;">
        <input type="url" class="admin-input prose-linkinput" placeholder="https://example.com" />
        <button type="button" class="admin-btn prose-linkapply">Link</button>
        <button type="button" class="admin-btn admin-btn-secondary prose-linkcancel">Cancel</button>
      </div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Behaviour
// ---------------------------------------------------------------------------

const exec = (cmd, arg) => document.execCommand(cmd, false, arg === undefined ? null : arg);

/** Replace the current selection with a block of already-rendered markup. */
function insertRendered(markup) {
  const range=getSelection().rangeCount?getSelection().getRangeAt(0):null;
  const node=range?.startContainer;
  const surface=(node?.nodeType===1?node:node?.parentElement)?.closest(".prose-surface");
  if(!surface)return;
  // Keep media and tables as siblings, even when the caret is in a table cell.
  const template=document.createElement("template");
  template.innerHTML=renderProse(markup);
  const block=template.content.firstElementChild;
  if(!block)return;
  if(block.matches("figure,audio,.prose-embed"))block.contentEditable="false";
  let anchor=node;
  while(anchor!==surface&&anchor.parentNode!==surface)anchor=anchor.parentNode;
  const tail=document.createElement("p");
  if(anchor===surface){
    surface.insertBefore(block,surface.childNodes[range.startOffset]||null);
  }else{
    if(anchor.nodeType===1&&anchor.matches("p,h2,h3,blockquote")){
      const rest=range.cloneRange();
      rest.setEndAfter(anchor.lastChild||anchor);
      if(anchor.lastChild)tail.append(rest.extractContents());
    }
    anchor.after(block);
  }
  if(!tail.hasChildNodes())tail.append(document.createElement("br"));
  block.after(tail);
  range.setStart(tail,0);range.collapse(true);
  getSelection().removeAllRanges();getSelection().addRange(range);
  tail.scrollIntoView({block:"center"});
}

function isUrl(text) {
  return /^(https?:\/\/|mailto:)\S+$/i.test(String(text || "").trim());
}

/**
 * Wire one editor: mirror the surface into the hidden textarea on every
 * change, so every existing save path keeps working untouched.
 */
function bindOne(root) {
  const id = root.getAttribute("data-prose-root");
  const surface = root.querySelector(`[data-prose-surface="${id}"]`);
  const source = root.querySelector(`#${CSS.escape(id)}`);
  const linkbar = root.querySelector(`[data-linkbar-for="${id}"]`);
  if (!surface || !source) return;

  // Browsers differ on what Enter produces; ask for paragraphs.
  try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch (err) { /* not fatal */ }

  surface.innerHTML = renderProse(source.value) || "<p><br></p>";
  surface.querySelectorAll(".prose-embed,figure").forEach(b=>b.contentEditable="false");

  const sync = () => {
    source.value = serialize(surface);
    source.dispatchEvent(new Event("input", { bubbles: true }));
  };

  surface.addEventListener("input", sync);


  // The last selection seen inside this surface. Focusing an element can
  // collapse the current selection, so the range is remembered as it moves
  // rather than read back at the moment a toolbar button is pressed.
  let lastRange = null;
  const remember = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if(surface.contains(range.commonAncestorContainer)){
      lastRange=range.cloneRange();
      for(const cmd of ["bold","italic","underline","strikeThrough","subscript","superscript"]){
        root.querySelector('[data-tool="'+cmd+'"]').setAttribute("aria-pressed",String(document.queryCommandState(cmd)));
      }
    }
  };
  for(const name of ["keyup","mouseup","focusout","input","touchend"]) surface.addEventListener(name,remember);

  /** Put the caret back where the author left it, then run `fn`. */
  const withSelection = (fn) => {
    surface.focus();
    if (lastRange && surface.contains(lastRange.commonAncestorContainer)) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(lastRange);
    }
    fn();
    sync();
  };

  const markExternal = () => {
    surface.querySelectorAll("a[href]").forEach((a) => {
      if (/^https?:/i.test(a.getAttribute("href") || "")) {
        a.setAttribute("target", "_blank");
        a.setAttribute("rel", "noopener noreferrer");
      }
    });
  };

  // --- paste: keep the document plain, and link a pasted URL -----------------
  surface.addEventListener("paste", (e) => {
    const text = (e.clipboardData || window.clipboardData).getData("text/plain");
    e.preventDefault();
    const sel = window.getSelection();
    const hasSelection = sel && !sel.isCollapsed && String(sel).trim() !== "";
    const image=e.clipboardData?.files?.[0];
    if(image?.type.startsWith("image/")){remember();media("image",image);return}
    if(!hasSelection && embedFor(text.trim()) && !/\s/.test(text.trim())){
      insertRendered("@video("+text.trim()+")");
    }else if (isUrl(text) && hasSelection) {
      exec("createLink", text.trim());
      markExternal();
    } else {
      exec("insertText", text);
    }
    sync();
  });

  // --- keyboard ------------------------------------------------------------
  surface.addEventListener("keydown", (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); openLinkbar(); }
    if (mod && e.key.toLowerCase() === "b") { e.preventDefault(); exec("bold"); sync(); }
    if (mod && e.key.toLowerCase() === "i") { e.preventDefault(); exec("italic"); sync(); }
  });

  // --- the link bar --------------------------------------------------------
  const input = linkbar.querySelector(".prose-linkinput");

  function openLinkbar() {
    if (!lastRange || lastRange.collapsed) {
      alert("Select the words you want to link first, then press Link.");
      return;
    }
    const holder = lastRange.commonAncestorContainer;
    const el = holder.nodeType === Node.ELEMENT_NODE ? holder : holder.parentElement;
    const existing = el ? el.closest("a") : null;
    input.value = existing ? existing.getAttribute("href") : "";
    linkbar.style.display = "flex";
    input.focus();
    input.select();
  }

  function closeLinkbar() {
    linkbar.style.display = "none";
  }

  function applyLink() {
    const url = input.value.trim();
    if (!escUrl(url)) { input.focus(); return; }
    withSelection(() => {
      exec("createLink", url);
      markExternal();
    });
    closeLinkbar();
  }

  linkbar.querySelector(".prose-linkapply").addEventListener("click", applyLink);
  linkbar.querySelector(".prose-linkcancel").addEventListener("click", closeLinkbar);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); applyLink(); }
    if (e.key === "Escape") { e.preventDefault(); closeLinkbar(); }
  });

  // --- toolbar -------------------------------------------------------------
  root.querySelectorAll("[data-tool]").forEach((btn) => {
    // mousedown, not click: the surface must not lose its selection first.
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      const tool = btn.getAttribute("data-tool");
      if(tool==="table"||tool==="audio"){
        remember();
        const table=tool==="table";
        const dialog=openDialog(table?'<h2>Insert table</h2><p>Paste tab-separated cells with a heading row.</p><textarea class="admin-textarea" aria-label="Table cells"></textarea>':'<h2>Insert audio</h2><label>HTTPS audio file<input type="url"></label>');
        dialog.insertAdjacentHTML("beforeend",'<p role="alert"></p><button class="admin-btn">Insert</button>');
        dialog.querySelector(".admin-btn").onclick=()=>{
          const text=dialog.querySelector("textarea,input").value.trim();
          const rows=text.split(/\r?\n/).map(line=>line.split("\t"));
          if(table?(rows.length<2||rows.some(r=>r.length!==rows[0].length)||text.includes("|")):!/^https:\/\/[^\s)]+$/.test(text)){
            dialog.querySelector("[role=alert]").textContent=table?"Use equal columns, at least two rows and no | characters.":"Enter a valid HTTPS URL.";return;
          }
          rows.splice(1,0,rows[0].map(()=>"---"));
          dialog.close();
          withSelection(()=>insertRendered(table?rows.map(r=>"| "+r.join(" | ")+" |").join("\n"):"@audio("+text+")"));
        };
        return;
      }
      if(tool==="image"||tool==="video"){remember();media(tool);return}
      if (tool === "link") { openLinkbar(); return; }

      withSelection(() => {
      switch (tool) {
        case "undo": case "redo": case "underline": case "strikeThrough":
        case "superscript": case "subscript": exec(tool);break;
        case "p": exec("formatBlock","p");break;
        case "code": case "mark": {
          const value=String(getSelection());
          if(value.trim())exec("insertHTML","<"+tool+">"+esc(value)+"</"+tool+">");
          break;
        }
        case "ps": {
          const p=document.createElement("p");
          p.innerHTML="<strong>P.S.</strong>&nbsp;";
          surface.append(p);
          const range=document.createRange();
          range.selectNodeContents(p);range.collapse(false);
          getSelection().removeAllRanges();getSelection().addRange(range);
          p.scrollIntoView({block:"center"});
          break;
        }
        case "bold":   exec("bold"); break;
        case "italic": exec("italic"); break;
        case "h2":     exec("formatBlock", "h2"); break;
        case "h3":     exec("formatBlock", "h3"); break;
        case "quote":  exec("formatBlock", "blockquote"); break;
        case "ul":     exec("insertUnorderedList"); break;
        case "ol":     exec("insertOrderedList"); break;
        case "unlink": exec("unlink"); break;
        case "clear":  exec("removeFormat"); exec("formatBlock", "p"); break;
        case "rule":   insertRendered("---"); break;
        case "note": {
          const text = (prompt("Margin note (it appears beside the word before the cursor):", "") || "").trim();
          if (!text) return;
          // Unmatched brackets would end the note early, so keep them balanced.
          const balanced = text.split("[").length === text.split("]").length ? text : text.replace(/[[\]]/g, "");
          exec("insertHTML", renderInline("^[" + balanced + "]"));
          break;
        }
        default: break;
      }
      markExternal();
      });
    });
  });

  // --- upload --------------------------------------------------------------
  function openDialog(html){
    const dialog=document.createElement("dialog");
    dialog.className="studio-dialog";
    dialog.innerHTML='<button type="button" aria-label="Close" class="dismiss">×</button>'+html;
    document.body.append(dialog);
    dialog.querySelector(".dismiss").onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    dialog.showModal();
    return dialog;
  }
  root.querySelector("[data-focus]").onclick=e=>{
    const active=root.classList.toggle("focus-mode");
    e.target.setAttribute("aria-pressed",String(active));
    e.target.textContent=active?"Exit focus":"Focus";
    if(active)root.scrollTop=0;
  };
  root.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&root.classList.contains("focus-mode")){
      e.preventDefault();root.querySelector("[data-focus]").click();
    }
  });
  root.querySelector("[data-preview]").onclick=()=>{
    const dialog=openDialog('<article class="article-body">'+renderProse(source.value)+'</article>');
    dialog.classList.add("reader-preview");
    const title=root.closest("#itemForm")?.querySelector("#item__title")?.value;
    if(title){const h=document.createElement("h1");h.textContent=title;dialog.querySelector("article").prepend(h)}
  };
  function media(type,file){
    const image=type==="image";
    const dialog=openDialog('<h2>'+(image?'Insert image':'Embed video')+'</h2><form>'+
      '<label>'+(image?'Image URL or /assets/ path':'YouTube or Vimeo URL')+'<input name="url"></label>'+
      (image?'<label>Or upload a public image · 8 MB maximum<input type="file" name="image" accept="image/jpeg,image/png,image/webp,image/gif"></label>'+
      '<small></small><label>Alternative text<input name="alt" required></label><label>Caption<input name="caption"></label>':'')+
      '<p role="alert"></p><button class="admin-btn">Insert</button></form>');
    const form=dialog.querySelector("form");
    if(file)form.querySelector("small").textContent="Clipboard · "+file.name;
    form.onsubmit=async e=>{
      e.preventDefault();
      const data=new FormData(form);
      let url=data.get("url").trim();
      const photo=data.get("image")?.size?data.get("image"):file;
      const button=form.querySelector("button");
      button.disabled=true;
      try{
        if(image && photo){
          const ext={"image/png":"png","image/jpeg":"jpg","image/gif":"gif","image/webp":"webp"}[photo.type];
          if(!ext||photo.size>8388608)throw Error("Choose a PNG, JPEG, WebP or GIF up to 8 MB.");
          const {supabase}=await import("/supabase.js?v=3.28.0");
          const bucket=supabase.storage.from("essay-media");
          const path=crypto.randomUUID()+"."+ext;
          const {error}=await bucket.upload(path,photo);
          if(error)throw error;
          url=bucket.getPublicUrl(path).data.publicUrl;
        }
        if(!url||/[\s()"]/.test(url)||(image?!/^(https?:\/\/|\/(?!\/))/.test(url):!embedFor(url)))
          throw Error("Check the media URL and provider.");
        if(!dialog.open||!root.isConnected)return;
        const alt=String(data.get("alt")||"").replaceAll("]","");
        const cap=String(data.get("caption")||"").replaceAll('"','”');
        dialog.close();
        withSelection(()=>insertRendered(image?"!["+alt+"]("+url+(cap?' "'+cap+'"':'')+")":"@video("+url+")"));
      }catch(err){form.querySelector("[role=alert]").textContent=err.message}
      finally{button.disabled=false}
    };
  }
  surface.addEventListener("dragover",e=>e.preventDefault());
  surface.addEventListener("drop",e=>{
    e.preventDefault();
    const file=e.dataTransfer.files[0];
    if(file?.type.startsWith("image/"))media("image",file);
  });
  const sourceBtn = root.querySelector(`[data-source-for="${id}"]`);
  sourceBtn.addEventListener("click", () => {
    const showingSource = source.style.display !== "none";
    if (showingSource) {
      surface.innerHTML = renderProse(source.value) || "<p><br></p>";
  surface.querySelectorAll(".prose-embed,figure").forEach(b=>b.contentEditable="false");
      source.style.display = "none";
      surface.style.display = "";
    } else {
      source.style.display = "";
      surface.style.display = "none";
    }
    lastRange=null;
    root.querySelectorAll("[data-tool]").forEach(b=>b.disabled=!showingSource);
    sourceBtn.classList.toggle("active", !showingSource);
    sourceBtn.setAttribute("aria-pressed", String(!showingSource));
  });

  // Typing in the source view still has to reach the document.
  const stats=()=>{
    const words=(source.value.replace(/!\[.*?\]\(.*?\)|@video\(.*?\)/g,"").match(/\S+/g)||[]).length;
    root.querySelector(".editor-meta").textContent=words.toLocaleString()+" words · "+Math.ceil(words/220)+" min read";
  };
  source.addEventListener("input",stats);stats();
}

export function bindProseEditors(container) {
  container.querySelectorAll("[data-prose-root]").forEach(bindOne);
}
