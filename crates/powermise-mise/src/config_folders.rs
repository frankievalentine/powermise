//! Config folders `mise dotfiles add` can take over: the ones already linked
//! into the dotfiles folder, and plain ones in `~/.config`. Reads names and
//! links only, never what's in a file.
use std::{
    fs,
    path::{Component, Path, PathBuf},
};

use serde::Serialize;

/// Apps people keep the config of, by its name in `~/.config`.
const KNOWN: &[(&str, &str)] = &[
    ("aerospace", "AeroSpace"),
    ("alacritty", "Alacritty"),
    ("bat", "bat"),
    ("borders", "JankyBorders"),
    ("btop", "btop"),
    ("fastfetch", "fastfetch"),
    ("fish", "fish"),
    ("gcloud", "Google Cloud CLI"),
    ("gh", "GitHub CLI"),
    ("ghostty", "Ghostty"),
    ("git", "Git"),
    ("helix", "Helix"),
    ("htop", "htop"),
    ("hypr", "Hyprland"),
    ("karabiner", "Karabiner-Elements"),
    ("kitty", "kitty"),
    ("lazygit", "lazygit"),
    ("nushell", "Nushell"),
    ("nvim", "Neovim"),
    ("rclone", "rclone"),
    ("sketchybar", "SketchyBar"),
    ("skhd", "skhd"),
    ("starship.toml", "Starship"),
    ("tmux", "tmux"),
    ("waybar", "Waybar"),
    ("wezterm", "WezTerm"),
    ("yabai", "yabai"),
    ("yazi", "Yazi"),
    ("zed", "Zed"),
    ("zellij", "Zellij"),
    ("zsh", "Zsh"),
];

/// Apps that keep their config under `AppData` on Windows, by folder. The rest
/// of `AppData` is caches and app data, so only these are offered.
const APP_DATA: &[&str] = &[
    "AppData/Local/lazygit",
    "AppData/Local/nvim",
    "AppData/Roaming/alacritty",
    "AppData/Roaming/bat",
    "AppData/Roaming/helix",
    "AppData/Roaming/nushell",
    "AppData/Roaming/Zed",
];

/// Folders where apps keep sign-ins, whatever their files are called.
const SIGN_INS: &[&str] = &[
    "1Password",
    "configstore",
    "containers",
    "doctl",
    "gcloud",
    "gh",
    "github-copilot",
    "glab-cli",
    "heroku",
    "hub",
    "netlify",
    "op",
    "rclone",
    "sops",
    "stripe",
];

/// How far into a folder the checks look.
const MAX_DEPTH: usize = 4;
const MAX_ENTRIES: usize = 4000;

/// Why powermise won't add a folder.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FolderBlock {
    /// The dotfiles folder has something at that path, which mise would
    /// overwrite without asking.
    CopyExists,
    /// It has relative links to files outside it, which moving would break.
    LinksOut,
    /// Too big to check all of it.
    TooBig,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigFolder {
    /// Below the home folder, as mise takes it: `~/.config/ghostty`.
    pub path: String,
    /// Where it is, or would move to.
    pub source: String,
    /// The app's name, when powermise knows it.
    pub name: Option<String>,
    /// Already a link to `source`, so adding it moves nothing.
    pub linked: bool,
    pub may_hold_sign_ins: bool,
    /// It's a Git repository of its own, which a dotfiles repository would
    /// record without its files.
    pub own_repository: bool,
    pub blocked: Option<FolderBlock>,
}

/// Expands `~` and drops `.` parts; `None` for a path that isn't absolute.
fn expand(path: &str, home: &Path) -> Option<PathBuf> {
    let full = match path.strip_prefix('~') {
        Some("") => home.to_path_buf(),
        Some(rest) => home.join(rest.strip_prefix(['/', '\\'])?),
        None => PathBuf::from(path),
    };
    full.is_absolute().then(|| full.components().collect())
}

fn tilde(path: &Path, home: &Path) -> String {
    path.strip_prefix(home).map_or_else(
        |_| path.display().to_string(),
        |rest| {
            let parts: Vec<_> = rest
                .components()
                .map(|part| part.as_os_str().to_string_lossy())
                .collect();
            format!("~/{}", parts.join("/"))
        },
    )
}

/// The paths `mise dotfiles status --json` says mise manages.
pub(crate) fn parse_dotfile_targets(json: &serde_json::Value) -> Vec<String> {
    ["files", "edits"]
        .iter()
        .filter_map(|part| json.get(part)?.as_array())
        .flatten()
        .filter_map(|entry| entry.get("target")?.as_str().map(str::to_owned))
        .collect()
}

#[derive(Default)]
struct Contents {
    sign_ins: bool,
    links_out: bool,
    too_big: bool,
}

/// Resolves `..` in the text of a path, without following links.
fn normalize(path: &Path) -> PathBuf {
    let mut result = PathBuf::new();
    for part in path.components() {
        match part {
            Component::ParentDir => {
                result.pop();
            }
            Component::CurDir => {}
            other => result.push(other),
        }
    }
    result
}

fn holds_sign_in(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    ["credential", "token", "secret", "password"]
        .iter()
        .any(|word| name.contains(word))
        || matches!(
            name.as_str(),
            "hosts.yml" | "hosts.json" | "auth.json" | "cookies" | ".env" | ".netrc"
        )
        || name.starts_with("id_")
        || [".pem", ".key", ".p12"]
            .iter()
            .any(|end| name.ends_with(end))
}

fn look_inside(root: &Path) -> Contents {
    let mut found = Contents::default();
    let mut waiting = vec![(root.to_path_buf(), 0)];
    let mut seen = 0;
    while let Some((folder, depth)) = waiting.pop() {
        let Ok(entries) = fs::read_dir(&folder) else {
            continue;
        };
        for entry in entries.flatten() {
            seen += 1;
            if seen > MAX_ENTRIES {
                found.too_big = true;
                return found;
            }
            let name = entry.file_name();
            let name = name.to_string_lossy();
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_symlink() {
                if let Ok(target) = fs::read_link(entry.path())
                    && target.is_relative()
                    && !normalize(&folder.join(target)).starts_with(root)
                {
                    found.links_out = true;
                }
            } else if kind.is_dir() {
                if name != ".git" && depth < MAX_DEPTH {
                    waiting.push((entry.path(), depth + 1));
                }
            } else if holds_sign_in(&name) {
                found.sign_ins = true;
            }
        }
    }
    found
}

/// Names in `folder`, sorted, leaving out ones that can't go in a command.
fn names(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| {
            !name
                .chars()
                .any(|letter| letter.is_control() || "'\"\\".contains(letter))
        })
        .collect();
    names.sort_by_key(|name| name.to_lowercase());
    names
}

/// Whether `path` itself is a link: a symlink, or a junction on Windows.
fn is_link(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|info| info.file_type().is_symlink())
}

/// Whether `path` is a link that ends at `source`.
fn links_to(path: &Path, source: &Path) -> bool {
    matches!((path.canonicalize(), source.canonicalize()), (Ok(a), Ok(b)) if a == b)
}

/// What could be added to mise: links in the home folder and `~/.config` that
/// already lead to the same path under `root` (mise's `dotfiles.root`), then
/// plain folders and files in `~/.config` (on Windows, only folders, and some
/// in `AppData`). `managed` is what mise has now.
pub fn find_config_folders(home: &Path, root: &str, managed: &[String]) -> Vec<ConfigFolder> {
    let Some(root) = expand(root, home) else {
        return Vec::new();
    };
    let managed: Vec<PathBuf> = managed
        .iter()
        .filter_map(|target| expand(target, home))
        .collect();
    // Two entries can't cover the same path, so neither side may contain
    // the other.
    let free = |path: &Path| {
        !managed
            .iter()
            .any(|target| target.starts_with(path) || path.starts_with(target))
            && !root.starts_with(path)
            && !path.starts_with(&root)
    };
    let config = home.join(".config");
    let mut candidates: Vec<PathBuf> = names(home)
        .iter()
        .filter(|name| name.starts_with('.'))
        .map(|name| home.join(name))
        .filter(|path| is_link(path))
        .collect();
    // Under a linked ~/.config, everything is in the dotfiles folder already.
    if !is_link(&config) {
        candidates.extend(
            names(&config)
                .iter()
                // mise writes the new entry to its own folder as it works.
                .filter(|name| !name.starts_with('.') && *name != "mise")
                .map(|name| config.join(name)),
        );
    }
    if cfg!(windows) {
        candidates.extend(
            APP_DATA
                .iter()
                .map(|path| home.join(path))
                .filter(|path| path.is_dir()),
        );
        // mise always links folders here, but copies a file unless Developer
        // Mode is on, and edits to a copy don't reach the dotfiles folder.
        candidates.retain(|path| is_link(path) || path.is_dir());
    }

    let mut folders: Vec<ConfigFolder> = candidates
        .into_iter()
        .filter(|path| free(path))
        .filter_map(|path| {
            let source = root.join(path.strip_prefix(home).ok()?);
            let linked = is_link(&path);
            if linked && !links_to(&path, &source) {
                return None;
            }
            let file_name = path.file_name()?.to_str()?;
            let contents = if linked || !path.is_dir() {
                Contents::default()
            } else {
                look_inside(&path)
            };
            let blocked = if linked {
                None
            } else if fs::symlink_metadata(&source).is_ok() {
                Some(FolderBlock::CopyExists)
            } else if contents.links_out {
                Some(FolderBlock::LinksOut)
            } else if contents.too_big {
                Some(FolderBlock::TooBig)
            } else {
                None
            };
            Some(ConfigFolder {
                name: KNOWN
                    .iter()
                    .find(|(known, _)| known.eq_ignore_ascii_case(file_name))
                    .map(|(_, name)| (*name).to_owned()),
                may_hold_sign_ins: !linked
                    && (contents.sign_ins
                        || SIGN_INS.contains(&file_name)
                        || holds_sign_in(file_name)),
                own_repository: !linked && path.join(".git").exists(),
                path: tilde(&path, home),
                source: tilde(&source, home),
                linked,
                blocked,
            })
        })
        .collect();
    folders.sort_by_key(|folder| !folder.linked);
    folders
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Links a folder the way mise does: a junction on Windows.
    fn link_folder(target: &Path, link: &Path) {
        #[cfg(unix)]
        std::os::unix::fs::symlink(target, link).unwrap();
        #[cfg(windows)]
        assert!(
            std::process::Command::new("cmd")
                .args(["/C", "mklink", "/J"])
                .args([link, target])
                .output()
                .unwrap()
                .status
                .success()
        );
    }

    struct Home(PathBuf);

    impl Home {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "powermise-config-folders-{name}-{}",
                std::process::id()
            ));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).unwrap();
            Self(path.canonicalize().unwrap())
        }

        fn write(&self, path: &str) {
            let path = self.0.join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "x").unwrap();
        }

        fn find(&self, managed: &[&str]) -> Vec<ConfigFolder> {
            let managed: Vec<String> = managed.iter().map(|&path| path.to_owned()).collect();
            find_config_folders(&self.0, "~/.dotfiles", &managed)
        }
    }

    impl Drop for Home {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn paths(folders: &[ConfigFolder]) -> Vec<&str> {
        folders.iter().map(|folder| folder.path.as_str()).collect()
    }

    #[test]
    fn a_linked_config_folder_is_one_entry() {
        let home = Home::new("linked");
        home.write(".dotfiles/.config/ghostty/config");
        home.write(".dotfiles/.vim/vimrc");
        home.write("elsewhere/.emacs.d/init.el");
        let link = |target: &str, link: &str| link_folder(&home.0.join(target), &home.0.join(link));
        link(".dotfiles/.config", ".config");
        link(".dotfiles/.vim", ".vim");
        // Not where mise would look for its source.
        link("elsewhere/.emacs.d", ".emacs.d");

        let found = home.find(&[]);
        assert_eq!(paths(&found), ["~/.config", "~/.vim"]);
        assert!(
            found
                .iter()
                .all(|folder| folder.linked && folder.blocked.is_none())
        );
        assert_eq!(found[0].source, "~/.dotfiles/.config");
        assert_eq!(paths(&home.find(&["~/.config"])), ["~/.vim"]);
    }

    /// Stow links to relative paths, and links files too.
    #[cfg(unix)]
    #[test]
    fn stow_links_are_found() {
        use std::os::unix::fs::symlink;

        let home = Home::new("stow");
        home.write(".dotfiles/.config/bat/config");
        home.write(".dotfiles/.zshrc");
        symlink(".dotfiles/.config", home.0.join(".config")).unwrap();
        symlink(".dotfiles/.zshrc", home.0.join(".zshrc")).unwrap();
        assert_eq!(paths(&home.find(&[])), ["~/.config", "~/.zshrc"]);
    }

    #[cfg(windows)]
    #[test]
    fn windows_offers_folders_and_known_app_data() {
        let home = Home::new("appdata");
        home.write(".config/starship.toml");
        home.write(".config/bat/config");
        home.write("AppData/Local/nvim/init.lua");
        home.write("AppData/Local/Temp/x");
        home.write("AppData/Roaming/Zed/settings.json");
        let found = home.find(&[]);
        assert_eq!(
            paths(&found),
            [
                "~/.config/bat",
                "~/AppData/Local/nvim",
                "~/AppData/Roaming/Zed"
            ]
        );
        assert_eq!(found[2].name.as_deref(), Some("Zed"));
        assert_eq!(found[1].source, "~/.dotfiles/AppData/Local/nvim");
    }

    #[test]
    fn plain_folders_are_named_and_checked() {
        let home = Home::new("plain");
        home.write(".config/ghostty/config");
        home.write(".config/mise/config.toml");
        home.write(".config/gh/config.yml");
        home.write(".config/thing/deep/api-token.txt");
        home.write(".config/nvim/.git/HEAD");
        home.write(".config/starship.toml");

        let found = home.find(&[]);
        assert_eq!(
            paths(&found),
            [
                "~/.config/gh",
                "~/.config/ghostty",
                "~/.config/nvim",
                #[cfg(unix)]
                "~/.config/starship.toml",
                "~/.config/thing"
            ]
        );
        let get = |name: &str| {
            found
                .iter()
                .find(|folder| folder.path.ends_with(name))
                .unwrap()
        };
        assert_eq!(get("ghostty").name.as_deref(), Some("Ghostty"));
        assert!(!get("ghostty").may_hold_sign_ins);
        assert!(get("/gh").may_hold_sign_ins);
        assert!(get("thing").may_hold_sign_ins);
        assert!(get("nvim").own_repository);
    }

    // Windows makes relative links only in Developer Mode.
    #[cfg(unix)]
    #[test]
    fn folders_mise_would_damage_are_blocked() {
        let home = Home::new("blocked");
        home.write(".config/zed/settings.json");
        home.write(".dotfiles/.config/zed/settings.json");
        home.write(".config/kitty/kitty.conf");
        home.write("shared/theme.conf");
        std::os::unix::fs::symlink(
            "../../shared/theme.conf",
            home.0.join(".config/kitty/theme.conf"),
        )
        .unwrap();
        home.write(".config/bat/themes/a");
        std::os::unix::fs::symlink("themes/a", home.0.join(".config/bat/current")).unwrap();

        let found = home.find(&[]);
        let blocks: Vec<_> = found
            .iter()
            .map(|folder| (folder.path.as_str(), folder.blocked))
            .collect();
        assert_eq!(
            blocks,
            [
                ("~/.config/bat", None),
                ("~/.config/kitty", Some(FolderBlock::LinksOut)),
                ("~/.config/zed", Some(FolderBlock::CopyExists)),
            ]
        );
    }

    #[test]
    fn a_second_copy_is_blocked() {
        let home = Home::new("copy");
        home.write(".config/zed/settings.json");
        home.write(".dotfiles/.config/zed/settings.json");
        assert_eq!(home.find(&[])[0].blocked, Some(FolderBlock::CopyExists));
    }

    #[test]
    fn what_mise_already_covers_is_left_out() {
        let home = Home::new("managed");
        home.write(".config/nvim/init.lua");
        home.write(".config/bat/config");
        assert_eq!(
            paths(&home.find(&["~/.config/nvim/init.lua"])),
            ["~/.config/bat"]
        );
        // A dotfile group over the whole home folder.
        assert!(home.find(&["~"]).is_empty());
    }

    #[test]
    fn a_dotfiles_folder_inside_config_is_not_offered() {
        let home = Home::new("root");
        home.write(".config/dotfiles/x");
        home.write(".config/bat/config");
        let found = find_config_folders(&home.0, "~/.config/dotfiles", &[]);
        assert_eq!(paths(&found), ["~/.config/bat"]);
        assert_eq!(found[0].source, "~/.config/dotfiles/.config/bat");
    }

    #[test]
    fn targets_come_from_files_and_edits() {
        let json = serde_json::json!({
            "files": [{ "target": "~/.config/ghostty", "state": "applied" }],
            "edits": [{ "target": "~/.claude.json" }],
        });
        assert_eq!(
            parse_dotfile_targets(&json),
            ["~/.config/ghostty", "~/.claude.json"]
        );
    }
}
