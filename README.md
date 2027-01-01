<div align="right">
  <a href="https://ko-fi.com/supermegaman">
    <img src="https://img.shields.io/badge/Ko--fi-F16061?style=flat&logo=ko-fi&logoColor=white" alt="Ko-fi" height="24" />
  </a>
</div>
<p align="center">
  <img src="https://raw.githubusercontent.com/SuperMegaMan97/ComfyUI-TreeStyles/main/icon.webp" alt="ComfyUI-TreeStyles icon" width="256" />
</p>

# ComfyUI-TreeStyles

Build image prompts by clicking saved descriptions. For example, choose **Forest**, then switch between **Morning** and **Sunset** without retyping the trees, path, or scenery.

- **Tree Styles** combines your choices into a prompt.
- **Tree Styles Creator** lets you make and edit those choices without writing code.

## Install

1. Open **ComfyUI Manager**, search for **TreeStyles**, and install **ComfyUI-TreeStyles**.
2. Restart ComfyUI and refresh your browser.
3. Double-click an empty spot on the canvas and search for **Tree Styles**.

## Pick a style

Add **Tree Styles** to a workflow that already generates images. You can try the preview before connecting anything.

1. Choose a file from **style_file**. Try `example.json` if available. If the list is empty, [make your own style](#make-your-own-style).
2. Click a category to see its options. Each choice includes the descriptions from the categories above it.
3. Combine choices from different branches. Click a category again to clear it and everything selected beneath it.

Check the preview at the bottom. **+Prompt** describes what you want in the image. **-Prompt** lists what you want to avoid. Drag the divider to give the preview more room.

<p align="center">
  <img src="https://raw.githubusercontent.com/SuperMegaMan97/ComfyUI-TreeStyles/main/example.webp" alt="Tree Styles with expandable categories and a prompt preview" width="720" />
</p>

## Connect your prompts

Find the two **CLIP Text Encode** nodes where you normally type prompts. Follow their wires to the sampler to see which feeds **positive** and which feeds **negative**.

Drag wires from the right side of **Tree Styles**.

| Output | Connect to |
| --- | --- |
| `+Prompt` | **text** on the positive encoder |
| `-Prompt` | **text** on the negative encoder |

If you only see a typing box, right-click the encoder and look for **Convert text to input**. Leave the **clip** wire connected.

Click **Run** or **Queue Prompt** to generate your image.

Already using a node that supplies prompt text? Connect it to the matching input on the left of **Tree Styles**. Its text appears before your selections in the preview after the first run.

## Make your own style

Add **Tree Styles Creator** to an empty workflow. It works without wires.

1. Type `Forest` in **Category**. Enter `pine trees, winding path` in **+Tags** and `buildings` in **-Tags**.
2. In the new fields under **Forest**, add **Morning** and **Sunset** at the same level. Give Morning the positive tags `soft light, mist` and Sunset the tags `golden sky, long shadows`.
3. Enter `forest.json` in **Filename**. Click **Run** to save it in the extension’s `Styles/` folder.
4. Refresh your browser. In **Tree Styles**, choose `forest.json` and click **Forest → Morning**.

The positive preview should read `pine trees, winding path, soft light, mist`. Turn off **Morning** and select **Sunset** to change just the lighting.

> **Saving with the same filename replaces the file.** To keep the original, choose a new name before clicking **Run**.

### Edit a saved style

- Click **Load JSON** to open a style file.
- Leave both tag fields empty to create a heading.
- Use **↑** and **↓** to rearrange choices.
- Clear a name and click outside the box to delete that entry and its entire branch.

## Add variety (optional)

Type `{mist|rain|snow}` in **+Tags** to pick one kind of weather at random. Use `{|mist}` to sometimes leave out the mist.

To reuse a list, save a plain-text file named `nature.toml` in the extension’s `Wildcards/` folder.

```toml
Weather = ["mist", "light rain", "falling snow"]
```

Enter `__nature/Weather__` in **+Tags**. Use two underscores on each side. Save your style, refresh, and select it to see the result.

Tree Styles changes its random choices between runs. To repeat the same choices, connect a fixed whole number to **seed** and keep your selections and files unchanged.

If **Wildcard Index** appears, leave it at `-1` for a random branch. Choose `0` for the first branch, `1` for the second.
