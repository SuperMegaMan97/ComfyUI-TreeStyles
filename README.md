# ComfyUI-TreeStyles

<p align="center">
  <img src="https://raw.githubusercontent.com/SuperMegaMan97/ComfyUI-TreeStyles/main/icon.webp" alt="ComfyUI-TreeStyles icon" width="256" />
</p>
<p align="center">
  <img src="https://raw.githubusercontent.com/SuperMegaMan97/ComfyUI-TreeStyles/main/example.webp" alt="ComfyUI-TreeStyles node preview" width="720" />
</p>

**Build, organize, and reuse prompts with a clickable style tree.**

ComfyUI-TreeStyles adds two lightweight custom nodes for managing hierarchical positive and negative prompts. Create reusable character presets, outfits, expressions, poses, and other styles without manually editing JSON.

## Features

- **Interactive style tree** — select multiple branches in a vertical, expandable hierarchy.
- **Cumulative tags** — inherit parent tags and automatically remove duplicate style tags.
- **Prompt chaining** — prepend existing positive and negative prompts through optional inputs.
- **Seeded wildcards** — use TOML wildcard pools, nested choices and seeded random prompt recipes.
- **Live prompt preview** — see resolved prompts before queueing; resize the preview within the node.
- **Visual editor** — create, load, edit, reorder, and save style trees without writing JSON.
- **Resizable interface** — both nodes adapt to their width and height; tag fields expand to fit their contents.

## Installation

**ComfyUI Manager:** Search for TreeStyles in the custom node manager and install it.

**Manual installation:** Run the following from your ComfyUI `custom_nodes` directory:

```bash
git clone https://github.com/SuperMegaMan97/ComfyUI-TreeStyles.git
```

Restart ComfyUI and refresh your browser.

Python 3.11+ requires no additional packages. Python 3.9–3.10 uses the conditional TOML parser dependency in `requirements.txt`.

## Nodes

Both nodes are available under the **Tree Styles** category.

| Node | Inputs | Outputs |
| :--- | :--- | :--- |
| **Tree Styles** | Optional `+Prompt`, `-Prompt`, seed, Wildcard Index | `+Prompt`, `-Prompt` (STRING) |
| **Tree Styles Creator** | None | None |

### Tree Styles

1. Select a JSON file from the dropdown. Files in `Styles/` and, for backward compatibility, the node pack's root directory are listed. If a filename exists in both locations, the version in `Styles/` takes priority.
2. Click a category to select it and reveal its subcategories. Click it again to deselect the entire branch.
3. Combine options across multiple branches to build your prompt.
4. Optionally connect existing positive or negative prompts to the matching inputs.
5. Connect the outputs to your text encoders or other prompt nodes.

Selected tags appear in the preview immediately. The output follows the tree’s top-to-bottom order, regardless of click order. Drag the horizontal divider above the preview to adjust its height between 10% and 50% of the usable tree/preview area. Connected prompt inputs appear in the preview after the workflow runs.

Refresh your browser to discover newly saved or updated JSON files.

### Tree Styles Creator

1. Enter a category name and, optionally, its positive and negative tags.
2. Add subcategories or sibling options using the automatically generated fields.
3. Use the **↑ / ↓** buttons to reorder entries within their own branch.
4. Enter a filename and queue the workflow to save your style tree.

To edit an existing tree, click **Load JSON** and select a file from the node pack's `Styles/` directory, or browse for a local JSON file. The editor automatically fills in the categories, tags, and filename.

- Entries without tags act as categories.
- Subcategory placeholders display the name of their immediate parent.
- Positive and negative tag fields automatically resize to show their full contents.
- To delete an entry and its descendants, clear its name and click outside the field.

> [!NOTE]
> The Creator works independently of the rest of your workflow. JSON files are saved in the installed node pack's `Styles/` folder. Existing root-level styles can still be selected in Tree Styles; move them into `Styles/` to edit them through the Creator's built-in file list. Saving with an existing filename replaces that file. An empty editor saves nothing.

## Wildcards: add random variations to your styles

A wildcard is a name that stands for a list of possible tags. Instead of choosing the same pose every time, for example, you can let Tree Styles choose a different pose when you run your workflow. You don't need another wildcard node.

### 1. Make your first wildcard file

1. Open the `ComfyUI/custom_nodes/ComfyUI-TreeStyles/Wildcards/` folder.
2. Create a new plain-text file with a text editor (Notepad, Kate, VS Code, etc.).
3. Save it as `my_styles.toml` (make sure it ends in `.toml`, not `.toml.txt`).
4. Paste in the following example and save it:

```toml
Colors = ["red", "green", "blue"]
Expressions = ["smile", "frown", "surprised"]
```

Each line gives a list a name. Put the possible choices inside square brackets, in quotes, separated by commas. You can use spaces and commas inside a quoted choice, such as `"blue shirt, long sleeves"`.

### 2. Use a wildcard in your style

Open **Tree Styles Creator**. Make a category called **Random Color**, then enter this in its positive tags:

```text
__my_styles/Colors__
```

Save the style JSON by entering a filename and queueing the Creator. Refresh the browser, then select your new JSON in **Tree Styles** and click **Random Color**. The preview will show one of the colors; the seed controls which one is picked.

The two underscores on each side tell Tree Styles that this is a wildcard. The filename goes before the slash, without the `.toml` extension. You can also write `__Colors__` if no other wildcard list has that name.

### 3. Create branches inside a TOML file

Let's say you want different kinds of poses, rather than one big list of poses. Add the following to the end of `my_styles.toml`:

```toml
[Poses]
Standing = ["standing", "hand on hip", "arms crossed"]
Sitting = ["sitting", "crossed legs", "sitting on chair"]
Action = ["running", "jumping", "walking"]
```

The heading `[Poses]` creates a group, and the lines below it create its branches. This is what it looks like as a tree:

```text
my_styles.toml
└── Poses
    ├── Standing
    ├── Sitting
    └── Action
```

To go a level deeper, use a dot in a TOML heading. For example, in another file called `clothes.toml`:

```toml
[Clothes.Shirts]
Blue = ["blue shirt", "blue sweater"]
Red = ["red shirt", "red sweater"]

[Clothes.Accessories]
Necklaces = ["gold necklace", "silver necklace"]
Earrings = ["hoop earrings", "stud earrings"]
```

When referring to these branches in a prompt, replace the dots with slashes:

| Enter in a style's tags | What Tree Styles chooses |
| :--- | :--- |
| `__my_styles/Poses__` | A random pose branch, then a pose from it |
| `__my_styles/Poses/Sitting__` | A random sitting pose |
| `__clothes/Clothes/Shirts__` | A random shirt color branch, then a shirt |
| `__clothes/Clothes/Shirts/Blue__` | A random blue shirt |

Names are not case-sensitive. The file name is optional when the remaining name/path is unique, but including it avoids confusion if another TOML file has the same name. You can have many TOML files in the Wildcards folder. Tree Styles looks through all of them.

> [!TIP]
> TOML headings apply to the lines that follow them. Put any top-level lists, like Colors, before the first heading. Use a new heading to start another group.

### 4. Other ways to randomize tags

You can combine regular tags, wildcards and choices in one prompt:

```text
solo, __my_styles/Poses__, {smile|frown}, {|looking at viewer}
```

| Syntax | What it does |
| :--- | :--- |
| `{red\|green\|blue}` | Chooses one of the three colors |
| `{\|smile}` | Either adds smile or adds nothing |
| `{1-3$$__Colors__\|__Colors__\|__Colors__}` | Picks one to three independent colors |

A wildcard choice can itself contain other wildcard references or a whole prompt. For example, add this list before any TOML heading in `my_styles.toml`:

```toml
Portrait = ["__my_styles/Poses/Standing__, close-up", "__my_styles/Poses/Sitting__, upper body"]
```

Calling `__my_styles/Portrait__` picks one of these complete combinations and then resolves its nested pose wildcard.

If Tree Styles cannot find a wildcard, it leaves the reference intact for another wildcard parser to handle. Avoid duplicate short names across files; use the full file/group/list path if a name is ambiguous. For a choice containing both local and unknown references, the local references are resolved while the surrounding choice syntax is retained for the other parser.

### 5. Choose a specific branch with Wildcard Index (optional)

Most users can skip this step. Indexing lets you pick a particular wildcard **branch** instead of choosing one at random.

1. In **Tree Styles Creator**, enter `__my_styles/Poses__` as a category's positive tags.
2. Click the small italic **i** button next to the negative tags field. This marks the category as an **Indexible Wildcard**.
3. Save the JSON file and open it in **Tree Styles**.
4. Indexible categories are marked with a small italic *i* next to their names. Click one to reveal **Wildcard Index**. Deselect all indexible categories and the number disappears.

For the Poses example above:

| Wildcard Index | What happens |
| ---: | :--- |
| -1 (default) | Choose a random branch and a random pose |
| 0 | Choose Standing, then a random standing pose |
| 1 | Choose Sitting, then a random sitting pose |
| 2 | Choose Action, then a random action pose |

The number starts at **0**, and follows the order written in the TOML file. It chooses the branch, **not** an individual tag. The seed still picks a random item within that branch.

If multiple indexible styles are active, the same number is applied to each of their eligible table references. Make sure the number exists in all of them; an out-of-range index reports an error. Ordinary wildcards, direct lists such as `__my_styles/Poses/Standing__`, and nested wildcard references inside a chosen recipe are not indexed. They keep their normal random behavior.

You can plug an external integer into Wildcard Index to select branches automatically. Hiding the number does not remove its saved value or disconnect its input.

To try it without making any files, open the included `example.json` and choose **Wildcards → Poses → Indexed** or **Wildcards → Camera Angles → Indexed**.

### 6. Seeds and the prompt preview

Tree Styles automatically randomizes the seed between runs. If you want to repeat the exact same wildcard choices, connect a fixed integer seed. With the same seed, index, selected styles, connected inputs and unchanged files, the output is repeatable.

The live preview uses the current seed and selections to show what will be generated. Connected seed, index and prompt values become available to the preview after execution. You can edit your TOML files at any time; Tree Styles reads the latest contents when it runs.

## Style structure

Organize your styles however you like. For example, a simplified branch from the included presets:

```text
Reze
├── Default
│   ├── Hair
│   │   ├── Bun
│   │   └── Loose
│   ├── Neck
│   ├── Legs
│   └── Shoes
├── Cafe
└── Casual
```

Selecting **Bun** includes the tags from **Reze**, **Default**, **Hair**, and **Bun**. Multiple selections combine their tags without repeating shared style tags.

The included `Styles/example.json` contains starter character and outfit presets for Reze and Yor. Use it as a reference or create your own trees with the editor.

<details>
<summary><strong>JSON format</strong> (optional)</summary>

Each entry supports `positive`, `negative`, and `children`, plus the optional boolean `indexible` (false by default).

```json
{
  "Reze": {
    "positive": "1girl, solo, reze \\(chainsaw man\\)",
    "negative": "",
    "children": {
      "Default": {
        "positive": "(white sleeveless blouse:1.2), black shorts",
        "negative": "apron",
        "children": {}
      }
    }
  }
}
```

Category names must be unique within the same branch.

**Parentheses and prompt weights**

The Creator preserves unescaped parentheses for prompt weighting and normalizes escaped parentheses for literal tags.

| Input in Creator | Saved JSON text |
| :--- | :--- |
| `(white blouse:1.2)` | `(white blouse:1.2)` |
| `reze \(chainsaw man\)` | `reze \\(chainsaw man\\)` |
| `reze \\(chainsaw man\\)` | `reze \\(chainsaw man\\)` |

JSON requires two backslashes to represent one literal backslash in the actual prompt.

</details>
