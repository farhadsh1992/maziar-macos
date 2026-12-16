# Projects and folders

Keywords: project, create, new, template, import, zip, arXiv, folder, Google Drive, iCloud, Dropbox, move, download, delete, trash, restore, rename, main file

## Create a project

On the Projects page choose **New project**, give it a name and pick a template (ACL, CVPR, NeurIPS, ICML and
more) or an empty document. The project opens in the editor.

## Import a project

Use **Import** on the Projects page to bring in a `.zip` of a LaTeX project (for example downloaded from
Overleaf) or an arXiv source. Overleaf projects whose main file is a `.txt` or `.ltx` file that starts with
`\documentclass` work too.

## Where projects are stored (project folders)

The Projects page shows where projects are stored. You can add more folders — for example one inside Google
Drive, iCloud or Dropbox (these are detected automatically) — remove them, filter the list by folder, and choose
where new projects go. Removing a folder only stops listing it; nothing is deleted. The round **↻** next to a
folder path checks that folder again right away.

## Move, download and delete

- **Move…** puts a project in another projects folder. Moving it into a Google Drive folder uploads it to Google
  Drive; moving it out removes it from there.
- **Download** saves the project as a `.zip` you can import again.
- **Delete** moves it to Trash (with Undo). **Delete forever** in Trash removes it from disk.

## Editing the same project on two computers

When a project lives in a synced folder (Google Drive, iCloud …) and is edited on another computer, the open
editor picks up the new version within a few seconds (your cursor stays put), new and removed files appear in the
file tree, and the Projects page refreshes when you return to it. If you had unsaved edits to that same file,
nothing is overwritten: a bar asks whether to load the new version or keep yours.

## The same project in two folders

If the same project exists in two folders (say an old copy on this computer and the live one in Google Drive),
Numenor uses the most recently changed copy and says where the older one is in the editor settings.

## Files and folders inside a project

Use the file tree on the left: create files and folders, rename, move by dragging, and upload images by dragging
them onto a folder (or with the upload button; uploads go to the selected folder). Moving a file onto one that
already exists is refused.

## Choosing the main file

The main file is the one that is compiled. It can be any `.tex` file, or a `.txt` / `.ltx` file that starts with
`\documentclass`. The choice is saved in the project, so it is the same for everyone who opens it.

## Writing status of text files

Use the trailing button on a TXT file in Project Files to mark it **To do**, **In progress** or **Done**, with an
optional note and date. The status follows the file when you rename or move it inside the project.
