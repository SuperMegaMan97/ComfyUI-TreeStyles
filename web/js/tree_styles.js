import { app } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";

const STYLE_CSS = `
.ts-root {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-family: sans-serif;
    font-size: 12px;
    color: #e6e6e6;
    background: #1e1e24;
    border: 1px solid #353542;
    border-radius: 6px;
    padding: 8px;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    max-width: none;
    overflow: hidden;
}
.ts-tree-host {
    flex: 1 1 auto;
    min-height: 0;
    min-width: 0;
    overflow: auto;
}
.ts-branch {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
}
.ts-children {
    margin-left: 10px;
    padding-left: 8px;
    border-left: 2px solid #4e6b9e;
    min-width: 0;
}
.ts-pill {
    align-self: flex-start;
    box-sizing: border-box;
    max-width: 100%;
    overflow-wrap: anywhere;
    background: #2a2a35;
    color: #d0d0de;
    border: 1px solid #424254;
    border-radius: 12px;
    padding: 4px 10px;
    font-size: 11px;
    cursor: pointer;
    user-select: none;
    transition: all 0.12s ease;
}
.ts-index-marker { margin-left: 4px; font-style: italic; font-size: 10px; opacity: .8; }
.ts-pill:hover {
    border-color: #6b8fd6;
    color: #ffffff;
}
.ts-pill.active {
    background: #3d6cb9;
    border-color: #79a7f2;
    color: #ffffff;
    font-weight: 600;
}
.ts-preview {
    padding-top: 2px;
    box-sizing: border-box;
    font-size: 10px;
    color: #a8b3cf;
    line-height: 1.35;
    word-break: break-word;
    flex: 0 0 var(--ts-preview-height, 25%);
    min-height: 0;
    max-height: 50%;
    overflow: auto;
}
.ts-preview-divider {
    flex: 0 0 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: ns-resize;
    touch-action: none;
    user-select: none;
    border-radius: 4px;
    background: #353542;
}
.ts-preview-divider::after {
    content: "";
    width: 28px;
    height: 2px;
    background: #78829b;
    border-radius: 2px;
}
.ts-preview-divider:hover, .ts-preview-divider:focus-visible {
    background: #4e6b9e;
}
.ts-preview b {
    color: #79a7f2;
}
.ts-preview .neg {
    color: #e07b7b;
}
.ts-prefix-note { color: #9ba3b9; margin-top: 4px; }
`;

function injectStyles() {
    if (document.getElementById("tree-styles-css")) return;
    const style = document.createElement("style");
    style.id = "tree-styles-css";
    style.textContent = STYLE_CSS;
    document.head.appendChild(style);
}

function div(className) {
    const element = document.createElement("div");
    element.className = className;
    return element;
}

const PREVIEW_PROPERTY = "treeStylesPreviewRatio";
const MAX_SEED = Number.MAX_SAFE_INTEGER;
const clampRatio = value => Math.max(0.10, Math.min(0.50, Number.isFinite(value) ? value : 0.25));

// Selection is serialized by the widget. Older workflows may still carry
// its obsolete socket. Use LiteGraph's API so later link indices follow it.
function removeSelectionSocket(node) {
    for (let i = (node.inputs?.length ?? 0) - 1; i >= 0; --i) {
        if (node.inputs[i].name === "selected_paths") node.removeInput(i);
    }
}

app.registerExtension({
    name: "TreeStyles.ClickableTree",

    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "TreeStyles") return;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = onNodeCreated?.apply(this, arguments);
            const node = this;
            removeSelectionSocket(node);
            const findWidget = name => node.widgets?.find(w => w.name === name);
            const fileWidget = findWidget("style_file");
            const hiddenWidget = findWidget("selected_paths");
            const seedWidget = findWidget("seed");
            const indexWidget = findWidget("wildcard_index");
            const seedControl = seedWidget?.linkedWidgets?.find(w => w.name === "control_after_generate")
                ?? findWidget("control_after_generate");
            const indexComputeSize = indexWidget?.computeSize;
            const indexHiddenDefault = indexWidget?.hidden;
            const indexOptionHiddenDefault = indexWidget?.options?.hidden;
            // Keep the original control serialized for existing workflow widget positions.
            function enforceRandomSeed() {
                if (!seedControl) return;
                seedControl.value = "randomize";
                seedControl.hidden = true;
                seedControl.options = {...seedControl.options, hidden: true};
                seedControl.computeSize = () => [0, -4];
            }
            enforceRandomSeed();
            if (seedWidget && !connected("seed")) seedWidget.value = Math.floor(Math.random() * (MAX_SEED + 1));
            if (seedControl) {
                const before = seedControl.beforeQueued;
                seedControl.beforeQueued = function () {
                    enforceRandomSeed();
                    if (!connected("seed")) return before?.apply(this, arguments);
                };
                const after = seedControl.afterQueued;
                seedControl.afterQueued = function () {
                    if (!connected("seed")) {
                        const result = after?.apply(this, arguments);
                        queueMicrotask(() => requestPreview());
                        return result;
                    }
                };
            }
            if (indexWidget) {
                indexWidget.serialize = true;
                indexWidget.label = "Wildcard Index";
                indexWidget.options = {...indexWidget.options, tooltip: "-1 for random wildcard index", dynamicPrompts: false, serialize: true};
                indexWidget.tooltip = "-1 for random wildcard index";
            }
            if (!fileWidget || !hiddenWidget || !node.addDOMWidget) return result;

            injectStyles();
            hiddenWidget.hidden = true;
            hiddenWidget.options = {...hiddenWidget.options, hidden:true, serialize:true, dynamicPrompts:false};
            hiddenWidget.serialize = true;
            hiddenWidget.dynamicPrompts = false;
            hiddenWidget.computeSize = () => [0, -4];

            let treeData = {};
            let activeFile = fileWidget.value || "example.json";
            let loadRequest = 0;
            let previewController = null;
            let previewKey = null;
            let observedSeed = null;
            let observedIndex = null;
            let configuring = false;
            let removed = false;
            const linkFields = {"+Prompt": "positive_input", "-Prompt": "negative_input",
                                seed: "seed", wildcard_index: "wildcard_index"};
            let linked = {};
            const selected = new Map();
            let selection = "[]";

            const container = div("ts-root");
            const treeHost = div("ts-tree-host");
            const divider = div("ts-preview-divider");
            divider.title = "Drag to resize prompt preview";
            divider.tabIndex = 0;
            divider.setAttribute("role", "separator");
            divider.setAttribute("aria-label", "Prompt preview height");
            divider.setAttribute("aria-orientation", "horizontal");
            divider.setAttribute("aria-valuemin", "10");
            divider.setAttribute("aria-valuemax", "50");
            const preview = div("ts-preview");
            container.append(treeHost, divider, preview);
            for (const area of [treeHost, preview]) {
                area.addEventListener("wheel", event => event.stopPropagation(), {passive:true});
            }

            node.properties ??= {};
            let previewRatio = clampRatio(node.properties[PREVIEW_PROPERTY]);
            function applyRatio(value, persist = false) {
                previewRatio = clampRatio(value);
                container.style.setProperty("--ts-preview-height", `${previewRatio * 100}%`);
                divider.setAttribute("aria-valuenow", String(Math.round(previewRatio * 100)));
                if (persist) {
                    (node.properties ??= {})[PREVIEW_PROPERTY] = previewRatio;
                    (node.graph || app.graph)?.change?.();
                }
            }
            applyRatio(previewRatio);

            let drag = null;
            divider.addEventListener("pointerdown", event => {
                if (event.button !== 0) return;
                event.preventDefault();
                event.stopPropagation();
                drag = {id:event.pointerId, y:event.clientY, ratio:previewRatio,
                        height:container.getBoundingClientRect().height};
                divider.setPointerCapture(event.pointerId);
            });
            divider.addEventListener("pointermove", event => {
                if (!drag || event.pointerId !== drag.id || !drag.height) return;
                event.preventDefault();
                event.stopPropagation();
                applyRatio(drag.ratio + (drag.y - event.clientY) / drag.height);
            });
            function finishDrag(event) {
                if (!drag || event.pointerId !== drag.id) return;
                drag = null;
                event.stopPropagation();
                if (divider.hasPointerCapture(event.pointerId)) divider.releasePointerCapture(event.pointerId);
                applyRatio(previewRatio, true);
            }
            divider.addEventListener("pointerup", finishDrag);
            divider.addEventListener("pointercancel", finishDrag);
            divider.addEventListener("lostpointercapture", finishDrag);
            divider.addEventListener("keydown", event => {
                if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                event.preventDefault();
                event.stopPropagation();
                applyRatio(previewRatio + (event.key === "ArrowUp" ? 0.05 : -0.05), true);
            });

            function connected(name) {
                return node.inputs?.some(input => input.name === name && input.link != null);
            }

            function numericValue(widget, fallback) {
                const upstream = widget && connected(widget.name) ? linked[widget.name] : null;
                const value = Number(upstream ?? widget?.value ?? fallback);
                return Number.isFinite(value) ? Math.max(fallback, Math.min(MAX_SEED, Math.trunc(value))) : fallback;
            }

            const currentSeed = () => numericValue(seedWidget, 0);
            const currentIndex = () => numericValue(indexWidget, -1);

            function updateIndexVisibility() {
                if (!indexWidget) return;
                const slot = node.inputs?.find(input => input.name === "wildcard_index");
                if (slot) slot.label = "Wildcard Index";
                const visible = [...selected.values()].some(path => {
                    let branch = treeData;
                    let entry;
                    for (const part of path) {
                        if (!branch || !Object.prototype.hasOwnProperty.call(branch, part)) return false;
                        entry = branch[part];
                        branch = entry?.children;
                    }
                    return entry?.indexible === true;
                });
                const hidden = visible ? indexHiddenDefault : true;
                const optionHidden = visible ? indexOptionHiddenDefault : true;
                if (indexWidget.hidden === hidden && indexWidget.options.hidden === optionHidden) return;
                // Never delete/reorder a widget or its matching socket.
                indexWidget.hidden = hidden;
                indexWidget.options.hidden = optionHidden;
                indexWidget.computeSize = visible ? indexComputeSize : () => [0, -4];
                node.setDirtyCanvas?.(true, true);
            }
            updateIndexVisibility();

            hiddenWidget.serializeValue = () => selection;
            const beforeQueued = hiddenWidget.beforeQueued;
            hiddenWidget.beforeQueued = function () {
                const result = beforeQueued?.apply(this, arguments);
                hiddenWidget.value = selection;
                return result;
            };
            // Also write the current state into saved workflow metadata.
            const onSerialize = node.onSerialize;
            node.onSerialize = function (info) {
                hiddenWidget.value = selection;
                const result = onSerialize?.apply(this, arguments);
                const index = node.widgets.filter(w => w.serialize !== false).indexOf(hiddenWidget);
                if (Array.isArray(info?.widgets_values) && index >= 0) {
                    info.widgets_values[index] = selection;
                }
                return result;
            };

            function syncSelection(notify = true) {
                selection = JSON.stringify([...selected.values()]);
                hiddenWidget.value = selection;
                if (notify) {
                    hiddenWidget.callback?.(selection, app.canvas, node);
                    (node.graph || app.graph)?.change?.();
                    node.setDirtyCanvas?.(true, true);
                }
            }

            function restoreSelection(value = hiddenWidget.value) {
                selected.clear();
                try {
                    const paths = JSON.parse(value || "[]");
                    if (Array.isArray(paths)) {
                        for (const path of paths) {
                            if (Array.isArray(path) && path.length && path.every(x => typeof x === "string")) {
                                // Older/API workflows may store only the leaf path.
                                for (let i = 1; i <= path.length; i++) selectPath(path.slice(0, i));
                            }
                        }
                    }
                } catch {}
                syncSelection(false);
            }

            function selectPath(path) {
                selected.set(JSON.stringify(path), path);
            }

            function removeDescendants(key) {
                const prefix = key.slice(0, -1) + ",";
                for (const entry of selected.keys()) {
                    if (entry === key || entry.startsWith(prefix)) selected.delete(entry);
                }
            }

            function promptLine(label, text, className = "") {
                const line = div(className);
                const heading = document.createElement("b");
                heading.textContent = label;
                line.append(heading, " " + (text || "(none)"));
                return line;
            }

            function note(text) {
                const line = div("ts-prefix-note");
                line.textContent = text;
                preview.append(line);
            }

            function showPrompt(positive, negative) {
                preview.replaceChildren(promptLine("+Prompt:", positive), promptLine("-Prompt:", negative, "neg"));
                const links = ["+Prompt", "-Prompt"].filter(connected);
                if (links.length) {
                    note(links.some(name => linked[name] == null)
                        ? "Connected prompts appear after running."
                        : "Connected prompts from the last run.");
                }
                if (connected("seed") && linked.seed == null) note("Connected seed available after running.");
                if (connected("wildcard_index") && linked.wildcard_index == null) note("Connected wildcard index available after running.");
            }

            function invalidatePreview() {
                previewController?.abort();
                previewController = null;
                previewKey = null;
            }

            async function requestPreview(refresh = false) {
                if (removed || configuring) return;
                const payload = {
                    file: fileWidget.value || activeFile,
                    selected_paths: selection,
                    seed: currentSeed(),
                    wildcard_index: currentIndex(),
                    positive_input: connected("+Prompt") ? linked["+Prompt"] || "" : "",
                    negative_input: connected("-Prompt") ? linked["-Prompt"] || "" : "",
                };
                observedSeed = payload.seed;
                observedIndex = payload.wildcard_index;
                const key = JSON.stringify(payload);
                const unchanged = key === previewKey;
                if (unchanged && !refresh) return;

                invalidatePreview();
                previewKey = key;
                if (!selected.size && !payload.positive_input && !payload.negative_input) {
                    showPrompt("", "");
                    return;
                }
                const controller = new AbortController();
                previewController = controller;
                if (!unchanged) {
                    preview.replaceChildren();
                    note("Resolving preview…");
                }
                try {
                    const response = await api.fetchApi("/tree_styles/preview", {
                        method: "POST",
                        headers: {"Content-Type":"application/json"},
                        body: key,
                        signal: controller.signal,
                    });
                    if (!response.ok) throw new Error(await response.text() || `HTTP ${response.status}`);
                    const data = await response.json();
                    if (removed || controller.signal.aborted) return;
                    if (payload.seed !== currentSeed() || payload.wildcard_index !== currentIndex() || payload.selected_paths !== selection || payload.file !== (fileWidget.value || activeFile)) {
                        requestPreview();
                        return;
                    }
                    if (typeof data.positive !== "string" || typeof data.negative !== "string") {
                        throw new Error("Invalid preview response.");
                    }
                    showPrompt(data.positive, data.negative);
                } catch (error) {
                    if (removed || controller.signal.aborted || error.name === "AbortError") return;
                    preview.replaceChildren();
                    note(`Could not resolve preview: ${error.message}`);
                } finally {
                    if (previewController === controller) previewController = null;
                }
            }

            function renderBranch(map, parent, mount) {
                if (!map || typeof map !== "object") return;
                const branch = div("ts-branch");
                mount.appendChild(branch);
                for (const [key, entry] of Object.entries(map)) {
                    const path = [...parent, key];
                    const pKey = JSON.stringify(path);
                    const active = selected.has(pKey);
                    const pill = div(active ? "ts-pill active" : "ts-pill");
                    pill.textContent = key;
                    if (entry?.indexible === true) {
                        const marker = document.createElement("i");
                        marker.className = "ts-index-marker";
                        marker.textContent = "i";
                        marker.title = "Indexible Wildcard";
                        pill.appendChild(marker);
                    }
                    branch.appendChild(pill);
                    let children;
                    function expand() {
                        if (!entry?.children || !Object.keys(entry.children).length) return;
                        children = div("ts-children");
                        pill.after(children);
                        renderBranch(entry.children, path, children);
                    }
                    if (active) expand();
                    pill.addEventListener("click", event => {
                        event.stopPropagation();
                        if (selected.has(pKey)) {
                            removeDescendants(pKey);
                            children?.remove();
                            children = null;
                        } else {
                            selected.set(pKey, path);
                            expand();
                        }
                        pill.classList.toggle("active", selected.has(pKey));
                        syncSelection();
                        updateIndexVisibility();
                        requestPreview();
                    });
                }
            }

            async function loadData() {
                const request = ++loadRequest;
                treeHost.textContent = "Loading styles…";
                try {
                    const response = await api.fetchApi(`/tree_styles/data?file=${encodeURIComponent(activeFile)}`);
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    const data = await response.json();
                    if (removed || request !== loadRequest) return;
                    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Expected a JSON object.");
                    treeData = data;
                    updateIndexVisibility();
                    treeHost.replaceChildren();
                    if (Object.keys(data).length) renderBranch(data, [], treeHost);
                    else treeHost.textContent = "No styles found in this JSON file.";
                    node.setDirtyCanvas?.(true, true);
                } catch (error) {
                    if (removed || request !== loadRequest) return;
                    treeData = {};
                    updateIndexVisibility();
                    treeHost.textContent = `Could not load styles: ${error.message}`;
                }
            }

            const widget = node.addDOMWidget("tree_ui", "custom", container, {
                serialize:false, hideOnZoom:false, hideInPanel:true,
                getMinHeight: () => 160,
                getHeight: () => "100%",
                afterResize() { this.width = node.size[0]; },
                onDraw(w) {
                    if (w.width !== node.size[0]) w.width = node.size[0];
                    // ComfyUI's seed control can change the value after queueing
                    // without invoking the normal widget callback.
                    if (currentSeed() !== observedSeed || currentIndex() !== observedIndex) requestPreview();
                },
            });
            widget.width = node.size?.[0];
            widget.serialize = false;
            widget.options.serialize = false;

            const fileCallback = fileWidget.callback;
            fileWidget.callback = function (value) {
                const r = fileCallback?.apply(this, arguments);
                if (configuring) return r;
                const next = typeof value === "string" ? value : fileWidget.value;
                if (next !== activeFile) {
                    activeFile = next;
                    fileWidget.value = next;
                    treeData = {};
                    updateIndexVisibility();
                    selected.clear();
                    syncSelection();
                    invalidatePreview();
                    loadData();
                    requestPreview();
                }
                return r;
            };

            for (const control of [seedWidget, indexWidget]) {
                if (!control) continue;
                const callback = control.callback;
                control.callback = function () {
                    const result = callback?.apply(this, arguments);
                    queueMicrotask(() => requestPreview());
                    return result;
                };
            }
            const connections = node.onConnectionsChange;
            node.onConnectionsChange = function (type, slot) {
                const r = connections?.apply(this, arguments);
                if (type !== 1) return r;
                const name = node.inputs?.[slot]?.name;
                if (!Object.prototype.hasOwnProperty.call(linkFields, name)) return r;
                delete linked[name];
                if (name === "wildcard_index") updateIndexVisibility();
                requestPreview();
                return r;
            };

            const executed = node.onExecuted;
            node.onExecuted = function (message) {
                const r = executed?.apply(this, arguments);
                for (const [name, field] of Object.entries(linkFields)) {
                    const value = message?.[field]?.[0];
                    if (connected(name) && typeof value === "string") linked[name] = value;
                }
                // Refresh current UI state, including files edited since the last preview.
                requestPreview(true);
                return r;
            };

            const configure = node.onConfigure;
            node.onConfigure = function (info) {
                configuring = true;
                try {
                    configure?.apply(this, arguments);
                    // Wait until LiteGraph has restored the graph's links.
                    queueMicrotask(() => removeSelectionSocket(node));
                    const saved = info?.widgets_values?.[node.widgets.indexOf(hiddenWidget)];
                    restoreSelection(typeof saved === "string" ? saved : hiddenWidget.value);
                    activeFile = fileWidget.value || "example.json";
                    linked = {};
                    enforceRandomSeed();
                    if (indexWidget && (indexWidget.value == null || !Number.isFinite(Number(indexWidget.value)))) indexWidget.value = -1;
                    treeData = {};
                    updateIndexVisibility();
                    applyRatio(node.properties?.[PREVIEW_PROPERTY]);
                } finally {
                    configuring = false;
                }
                invalidatePreview();
                loadData();
                requestPreview();
            };

            const onRemoved = node.onRemoved;
            node.onRemoved = function () {
                removed = true;
                loadRequest++;
                invalidatePreview();
                return onRemoved?.apply(this, arguments);
            };

            node.setSize([380, 380]);
            widget.width = node.size[0];
            restoreSelection();
            loadData();
            requestPreview();
            return result;
        };
    },
});
