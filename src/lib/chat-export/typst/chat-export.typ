// The look of the PDF, DOCX and HTML exports. Fixed: `typst.ts` writes a
// document that imports this file and calls only these functions and
// Typst's own elements, with everything from the chat as string literals.
//
// One vocabulary, two renderings:
// - pages (PDF, DOCX): A4 with a header and footer, the app's light theme.
//   For DOCX (`sys.inputs.format == "docx"`) boxes have square corners:
//   Word cannot draw a rounded frame and would make a picture of it, text
//   included; a square one stays an editable table cell.
// - HTML (`target() == "html"`): semantic elements with classes, styled by
//   `chat-export.css`, reflowing at any width, light and dark.

#let docx = sys.inputs.at("format", default: "pdf") == "docx"

/// A corner radius, square in DOCX.
#let corner(radius) = if docx { 0pt } else { radius }

// --- Tokens (the app's light theme) -----------------------------------------
#let ink = rgb("#18181b")
#let muted = rgb("#71717a")
#let faint = rgb("#a1a1aa")
#let line-color = rgb("#e4e4e7")
#let subtle = rgb("#f4f4f5")
#let bubble = rgb("#ececed")
#let primary = rgb("#0485f7")
#let primary-soft = rgb("#eaf4ff")
#let danger = rgb("#dc2626")
#let danger-soft = rgb("#fef2f2")

#let sans = ("Geist", "Noto Sans Bengali")
#let mono = ("Geist Mono", "Noto Sans Bengali")

/// `html.elem` with an optional class.
#let tag(name, class: none, attrs: (:), body) = html.elem(
  name,
  attrs: if class == none { attrs } else { attrs + (class: class) },
  body,
)

// --- Pieces ---------------------------------------------------------------------
/// The app's mark: one picture (the blue tile and the sparkles), so Word
/// embeds it as is.
#let logo(size: 14pt) = context if target() == "html" {
  // Drawn by the stylesheet (`--chat-export-logo`), once for the whole file.
  html.elem("span", attrs: (class: "logo", "aria-hidden": "true"))
} else {
  box(baseline: 20%, image("logo.svg", width: size, height: size))
}

/// Round in every format: in DOCX the circle becomes a picture (a
/// `docx/fallback` warning, expected), which is fine for two letters no one
/// edits.
#let initials-avatar(initials, size: 18pt) = box(
  width: size,
  height: size,
  radius: 50%,
  fill: ink,
  align(center + horizon, text(
    size: size * 0.4,
    weight: "semibold",
    fill: white,
    tracking: 0.02em,
    initials,
  )),
)

// --- Document ---------------------------------------------------------------
/// Digits in the reader's script (`digits`: the ten of them, or none).
#let numeral(n, digits) = if digits == none { str(n) } else {
  str(n).clusters().map(c => digits.at(int(c))).join()
}

#let paged-document(
  app-name, app-url, kicker, title, meta, exported, page-label, digits, body,
) = {
  set page(
    paper: "a4",
    margin: (x: 22mm, top: 27mm, bottom: 22mm),
    header-ascent: 35%,
    footer-descent: 40%,
    header: {
      set text(size: 8.5pt)
      grid(
        // The logo in a cell of its own and fixed columns: in Word, a
        // picture beside text in one cell goes on a line of its own.
        columns: (13pt, 1fr, 1fr),
        align: (left + horizon, left + horizon, right + horizon),
        column-gutter: (6pt, 12pt),
        logo(size: 13pt),
        text(weight: "semibold", fill: ink, app-name),
        {
          show link: set text(fill: muted)
          app-url
        },
      )
      v(-4pt)
      line(length: 100%, stroke: 0.5pt + line-color)
    },
    footer: context {
      set text(size: 8pt, fill: muted)
      grid(
        columns: (1fr, 1fr),
        align: (left, right),
        exported,
        page-label
          .replace("{current}", numeral(counter(page).get().first(), digits))
          .replace("{total}", numeral(counter(page).final().first(), digits)),
      )
    },
  )
  set text(font: sans, size: 10pt, fill: ink)
  set par(leading: 0.72em, spacing: 1.05em, justify: false)
  set list(indent: 2pt, body-indent: 7pt, marker: text(fill: muted)[•])
  set enum(indent: 2pt, body-indent: 7pt, numbering: n => text(fill: muted)[#n.])

  show link: set text(fill: primary)
  show strong: set text(weight: "semibold")

  // Inline code.
  show raw.where(block: false): it => box(
    fill: subtle,
    stroke: 0.5pt + line-color,
    inset: (x: 3pt),
    outset: (y: 2.5pt),
    radius: corner(3pt),
    text(font: mono, size: 0.88em, it),
  )

  // Code blocks: the language as a small label, mono on a soft card.
  show raw.where(block: true): it => block(
    width: 100%,
    fill: subtle,
    stroke: 0.5pt + line-color,
    radius: corner(7pt),
    inset: (x: 11pt, top: if it.lang != none { 8pt } else { 10pt }, bottom: 10pt),
    breakable: true,
    {
      if it.lang != none {
        text(size: 7pt, fill: muted, font: mono, upper(it.lang))
        v(3pt)
      }
      set par(leading: 0.62em)
      text(font: mono, size: 8.4pt, it)
    },
  )

  // Headings inside answers.
  show heading: set text(weight: "semibold")
  show heading.where(level: 1): set text(size: 14pt)
  show heading.where(level: 2): set text(size: 12pt)
  show heading.where(level: 3): set text(size: 10.5pt)
  show heading.where(level: 4): set text(size: 10pt)
  show heading: set block(above: 1.4em, below: 0.75em)

  // Quotes: a quiet bar, like the app.
  show quote.where(block: true): it => block(
    stroke: (left: 2pt + line-color),
    inset: (left: 11pt, y: 2pt),
    text(fill: muted, it.body),
  )

  // Tables: header row on a soft fill, horizontal rules only.
  set table(
    stroke: (x, y) => (
      bottom: 0.5pt + line-color,
      top: if y == 0 { 0.5pt + line-color } else { none },
    ),
    fill: (x, y) => if y == 0 { subtle },
    inset: (x: 8pt, y: 6.5pt),
    align: left,
  )
  show table.cell.where(y: 0): set text(weight: "semibold", size: 9pt)
  show table: set text(size: 9pt)
  show table: it => block(width: 100%, it)

  // Title block.
  block(below: 22pt, {
    text(size: 8pt, fill: muted, weight: "medium", tracking: 0.08em, upper(kicker))
    v(4pt)
    text(size: 21pt, weight: "semibold", tracking: -0.01em, title)
    v(6pt)
    text(size: 9pt, fill: muted, meta.join(h(6pt) + text(fill: faint)[·] + h(6pt)))
    v(12pt)
    line(length: 100%, stroke: 0.5pt + line-color)
  })

  body
}

#let html-document(app-name, app-url, kicker, title, meta, exported, body) = {
  // Code blocks carry their language as a label.
  show raw.where(block: true): it => tag("figure", class: "code", {
    if it.lang != none { tag("figcaption", upper(it.lang)) }
    it
  })
  tag("header", class: "app", {
    logo()
    tag("span", class: "app-name", app-name)
    tag("span", class: "app-url", app-url)
  })
  tag("main", class: "chat", {
    tag("div", class: "title-block", {
      tag("p", class: "kicker", kicker)
      tag("h1", title)
      tag("p", class: "meta", meta.join(" · "))
    })
    body
  })
  tag("footer", class: "exported", exported)
}

#let chat-export(
  app-name: none,
  app-url: none,
  kicker: "Conversation",
  title: none,
  meta: (),
  exported: none,
  // "Page {current} of {total}".
  page-label: "{current} / {total}",
  digits: none,
  lang: "en",
  body,
) = {
  set document(title: title)
  set text(lang: lang)
  context if target() == "html" {
    html-document(app-name, app-url, kicker, title, meta, exported, body)
  } else {
    paged-document(app-name, app-url, kicker, title, meta, exported, page-label, digits, body)
  }
}

// --- Messages ---------------------------------------------------------------

/// The line above a message: who wrote it and when. Kept with what follows.
#let message-label(avatar, name, detail, side: left) = block(
  width: 100%,
  sticky: true,
  below: 7pt,
  align(side, {
    set text(size: 8.5pt)
    let who = [#text(weight: "semibold", name)#h(6pt)#text(fill: muted, detail)]
    grid(
      columns: 2,
      column-gutter: 7pt,
      align: horizon,
      ..if side == right { (who, avatar) } else { (avatar, who) },
    )
  }),
)

#let html-label(avatar, name, detail) = tag("div", class: "label", {
  avatar
  tag("span", class: "name", name)
  tag("span", class: "detail", detail)
})

/// The user's message: on the right, in a bubble, as in the app.
#let user-message(name: none, initials: none, time: none, attachments: none, body) = context if target() == "html" {
  tag("article", class: "message user", {
    html-label(tag("span", class: "avatar", attrs: ("aria-hidden": "true"), initials), name, time)
    tag("div", class: "bubble", {
      body
      attachments
    })
  })
} else {
  block(
    width: 100%,
    above: 20pt,
    below: 20pt,
    {
      message-label(initials-avatar(initials), name, time, side: right)
      let inner = {
        body
        if attachments != none {
          v(8pt)
          attachments
        }
      }
      let pad = (x: 12pt, y: 10pt)
      layout(size => {
        let limit = size.width * 82%
        let natural = measure(inner).width + 2 * pad.x
        align(right, block(
          width: calc.min(natural, limit),
          fill: bubble,
          radius: corner((top-left: 12pt, top-right: 3pt, bottom-left: 12pt, bottom-right: 12pt)),
          inset: pad,
          breakable: true,
          align(left, inner),
        ))
      })
    },
  )
}

/// The assistant's answer: full width, under the app's mark.
#let assistant-message(name: "Assistant", model: none, time: none, body) = context if target() == "html" {
  tag("article", class: "message assistant", {
    html-label(logo(), name, if model != none { model + " · " + time } else { time })
    tag("div", class: "answer", body)
  })
} else {
  block(
    above: 20pt,
    below: 20pt,
    {
      message-label(
        logo(size: 18pt),
        name,
        if model != none { [#model#h(5pt)#text(fill: faint)[·]#h(5pt)#time] } else { time },
      )
      block(inset: (left: 25pt), body)
    },
  )
}

// --- Parts of a message -----------------------------------------------------------

#let file-chip(name, kind) = if docx {
  // One bordered box of text: Word keeps it as a cell, in line.
  box(
    stroke: 0.5pt + line-color,
    inset: (x: 6pt, y: 4pt),
    baseline: 25%,
    text(size: 8.5pt, {
      if kind != none {
        text(size: 6.5pt, weight: "bold", fill: primary, kind)
        h(5pt)
      }
      name
    }),
  )
} else {
  box(
    fill: white,
    stroke: 0.5pt + line-color,
    radius: 6pt,
    inset: (x: 7pt, y: 5pt),
    baseline: 35%,
    grid(
      columns: 2,
      column-gutter: 6pt,
      align: horizon,
      box(
        width: 14pt,
        height: 16pt,
        radius: 2.5pt,
        fill: primary-soft,
        align(center + horizon, text(size: if kind != none and kind.len() > 3 { 4.5pt } else { 5.5pt }, weight: "bold", fill: primary, kind)),
      ),
      text(size: 8.5pt, name),
    ),
  )
}

/// `attachments(("report.pdf", "PDF"), ("notes", none))`.
#let attachments(..files) = context if target() == "html" {
  tag("ul", class: "files", for (name, kind) in files.pos() {
    tag("li", {
      if kind != none { tag("span", class: "kind", kind) }
      name
    })
  })
} else {
  set par(leading: 1.1em)
  files.pos().map(((name, kind)) => file-chip(name, kind)).join(h(5pt))
}

/// Questions the assistant asked, with the user's answers.
/// `questions(label: .., skipped: .., (question: .., answer: .. or none), ..)`.
#let questions(label: "Questions from the assistant", skipped: "Skipped", ..items) = context if target() == "html" {
  tag("section", class: "questions", {
    tag("p", class: "section-label", label)
    tag("dl", for q in items.pos() {
      tag("dt", q.question)
      if q.answer == none { tag("dd", class: "skipped", skipped) } else { tag("dd", q.answer) }
    })
  })
} else {
  block(
    width: 100%,
    stroke: 0.5pt + line-color,
    radius: corner(8pt),
    inset: 12pt,
    above: 12pt,
    below: 12pt,
    breakable: true,
    {
      text(size: 7.5pt, weight: "medium", fill: muted, tracking: 0.06em, upper(label))
      v(8pt)
      let rows = items.pos()
      for (i, q) in rows.enumerate() {
        text(size: 9.5pt, weight: "semibold", q.question)
        v(3pt)
        if q.answer == none {
          text(size: 9.5pt, fill: muted, style: "italic", skipped)
        } else {
          grid(
            columns: (auto, 1fr),
            column-gutter: 6pt,
            text(fill: primary, size: 9.5pt)[↳], text(size: 9.5pt, q.answer),
          )
        }
        if i < rows.len() - 1 { v(9pt) }
      }
    },
  )
}

/// The pages an answer drew on, numbered.
/// `sources(label: .., (title: .., site: .., url: ..), ..)`.
#let sources(label: "Sources", ..items) = context if target() == "html" {
  tag("section", class: "sources", {
    tag("p", class: "section-label", label)
    tag("ol", for s in items.pos() {
      tag("li", {
        link(s.url, s.title)
        tag("span", class: "site", s.site)
      })
    })
  })
} else {
  block(
    width: 100%,
    above: 14pt,
    breakable: true,
    {
      text(size: 7.5pt, weight: "medium", fill: muted, tracking: 0.06em, upper(label))
      v(6pt)
      let entries = items.pos()
      grid(
        columns: (14pt, 1fr),
        row-gutter: 6pt,
        ..entries
          .enumerate()
          .map(((i, s)) => (
            text(size: 8.5pt, fill: muted)[#(i + 1).],
            {
              set text(size: 8.5pt)
              link(s.url, text(weight: "medium", fill: ink, s.title))
              h(5pt)
              text(fill: faint, s.site)
            },
          ))
          .flatten(),
      )
    },
  )
}

/// A note under an answer that did not finish.
#let stopped-notice(body) = context if target() == "html" {
  tag("p", class: "notice stopped", body)
} else {
  block(above: 10pt, {
    set text(size: 8.5pt, fill: muted)
    box(width: 6pt, height: 6pt, radius: corner(1.2pt), fill: muted, baseline: -0.5pt)
    h(6pt)
    body
  })
}

#let error-notice(body) = context if target() == "html" {
  tag("p", class: "notice error", body)
} else {
  block(
    width: 100%,
    fill: danger-soft,
    stroke: 0.5pt + danger.lighten(65%),
    radius: corner(7pt),
    inset: (x: 11pt, y: 9pt),
    above: 10pt,
    text(size: 9pt, fill: danger.darken(15%), body),
  )
}

/// `---` in an answer.
#let rule() = context if target() == "html" {
  html.elem("hr")
} else {
  block(above: 1.3em, below: 1.3em, line(length: 100%, stroke: 0.5pt + line-color))
}

/// A task list item, `- [ ]` / `- [x]`.
#let task(done, body) = grid(
  columns: (12pt, 1fr),
  column-gutter: 3pt,
  box(
    width: 9pt,
    height: 9pt,
    radius: corner(2pt),
    baseline: 1pt,
    stroke: if done { none } else { 0.7pt + faint },
    fill: if done { primary } else { none },
    if done { align(center + horizon, text(size: 6.5pt, fill: white, weight: "bold")[✓]) },
  ),
  if done { text(fill: muted, strike(body)) } else { body },
)

/// A GFM task list: `tasks((true, [Done]), (false, [To do]))`.
#let tasks(..items) = context if target() == "html" {
  tag("ul", class: "tasks", for (done, body) in items.pos() {
    tag("li", class: if done { "done" } else { "open" }, {
      html.elem("input", attrs: (type: "checkbox", disabled: "", ..if done { (checked: "") }))
      tag("span", body)
    })
  })
} else {
  block(above: 1.05em, below: 1.05em, stack(
    spacing: 0.62em,
    ..items.pos().map(((done, body)) => task(done, body)),
  ))
}
