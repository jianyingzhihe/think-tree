# Think Tree

Think Tree is a lightweight local web app for turning a hierarchical Markdown file into a clickable task tree.

It is designed for workflows like:

- keeping a `progress.md` file on your desktop
- breaking a project into pages and nested nodes
- editing node content in place
- previewing the current node's Markdown, including images
- exporting the tree back to Markdown

The app runs locally in your browser. Nothing is uploaded anywhere.

## Features

- Render `# / ## / ### / ####` headings as a visual tree
- Treat each `#` heading as a page
- Edit node title and body in the UI
- Real-time Markdown preview for the currently selected node
- Support local image rendering from relative paths inside the current `.md` file
- Save the edited tree back to the original Markdown file
- Auto-generate a few child-node suggestions from the current node content
- Optional node colors using heading metadata like `<!--pm: color=#4caf50-->`

## Project Structure

```text
think-tree/
├─ app.py
├─ launch_think_tree.ps1
├─ start_think_tree.cmd
├─ requirements.txt
└─ think_tree/
   ├─ __init__.py
   ├─ markdown_tree.py
   ├─ server.py
   └─ static/
      ├─ app.js
      ├─ index.html
      └─ styles.css
```

## Requirements

- Python 3.10+
- Windows PowerShell if you want to use the included launch script

## Quick Start

### 1. Clone the repo

```bash
git clone https://github.com/jianyingzhihe/think-tree.git
cd think-tree
```

### 2. Create a virtual environment

```bash
python -m venv .venv
```

On Windows PowerShell:

```powershell
.venv\Scripts\Activate.ps1
```

On `cmd`:

```bat
.venv\Scripts\activate.bat
```

### 3. Install dependencies

```bash
pip install -r requirements.txt
```

### 4. Start the app

Cross-platform:

```bash
python -m uvicorn app:app --host 127.0.0.1 --port 8890
```

Then open:

```text
http://127.0.0.1:8890
```

On Windows, you can also double-click:

```text
start_think_tree.cmd
```

## Default File Behavior

By default, Think Tree tries to open:

```text
C:\Users\<YourUser>\Desktop\progress.md
```

If that file does not exist, the app falls back to a sample tree.

You can also open any Markdown file explicitly by passing a `path` query parameter:

```text
http://127.0.0.1:8890/?path=C:\Users\Administrator\Desktop\progress.md
```

## Markdown Conventions

- `# Heading` creates a page
- `## / ### / ####` create nested nodes under that page
- Node content is everything between one heading and the next heading
- The tree view shows titles only
- The right panel shows the current node's editable content and rendered Markdown preview

Example:

```md
# todo

High-level goals for this page.

## model

- rerun the experiment
- compare with baseline

### notes

![result](./images/result.png)
```

## Node Colors

You can store a color in the Markdown heading itself:

```md
## training run <!--pm: color=#4caf50-->
```

That color will be preserved when the document is saved back.

## Local Images

The node preview resolves images relative to the currently opened Markdown file.

For example, if your file is:

```text
C:\Users\Administrator\Desktop\progress.md
```

and the node content contains:

```md
![chart](./images/chart.png)
```

then Think Tree will look for:

```text
C:\Users\Administrator\Desktop\images\chart.png
```

## Typical Workflow

1. Keep one Markdown file such as `progress.md`.
2. Use `#` headings to split major workstreams into pages.
3. Use deeper headings to break work into nested tasks.
4. Click any node to edit its content.
5. Use the right-side preview to inspect Markdown and images quickly.
6. Save back to the original file.

## Development Notes

The backend is a small FastAPI app:

- `think_tree/server.py` exposes the HTTP API
- `think_tree/markdown_tree.py` handles Markdown parsing and serialization
- `think_tree/static/` contains the browser UI

Useful endpoints:

- `GET /api/health`
- `GET /api/default-path`
- `GET /api/document?path=...`
- `POST /api/save`
- `POST /api/export`
- `POST /api/parse`
- `POST /api/suggest`

## License

No license file has been added yet. If you want this repo to be reusable by others, add one explicitly.
