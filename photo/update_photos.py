#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Автоматическое обновление data/projects.xml по структуре папок с фотографиями.
Запуск на macOS: python3 update_photos.py (из корня сайта, где лежит папка ph/).
"""

import os
import re
import xml.etree.ElementTree as ET
from xml.dom import minidom

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
PH_DIR = os.path.join(ROOT_DIR, "ph")
XML_PATH = os.path.join(ROOT_DIR, "data", "projects.xml")
VALID_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def load_existing_xml(path):
    """Сохраняет метаданные существующих проектов и ручные теги/страны."""
    data = {}
    if not os.path.exists(path):
        return data
    try:
        tree = ET.parse(path)
        root = tree.getroot()
    except Exception:
        return data

    for proj in root.findall("project"):
        dir_val = (proj.get("dir") or "").strip().strip("/")
        if not dir_val:
            continue
        slug = (proj.get("slug") or "").strip()
        title = (proj.get("title") or "").strip()
        manifesto = (proj.findtext("manifesto") or "").strip()
        tags = [t.text.strip() for t in proj.findall("./tags/tag") if t.text and t.text.strip()]
        countries = [c.text.strip() for c in proj.findall("./countries/country") if c.text and c.text.strip()]

        photo_tags = {}
        for pt in proj.findall("./photoTags/photo"):
            fid = pt.get("id")
            if fid:
                photo_tags[fid] = [t.text.strip() for t in pt.findall("tag") if t.text and t.text.strip()]

        photo_countries = {}
        for pc in proj.findall("./photoCountries/photo"):
            fid = pc.get("id")
            if fid:
                photo_countries[fid] = [c.text.strip() for c in pc.findall("country") if c.text and c.text.strip()]

        files_map = {}
        for f_el in proj.findall("./files/file"):
            fid = (f_el.get("id") or "").strip()
            fname = (f_el.text or "").strip()
            if fid and fname:
                files_map[fid] = fname

        data[dir_val] = {
            "slug": slug,
            "title": title,
            "manifesto": manifesto,
            "tags": tags,
            "countries": countries,
            "photoTags": photo_tags,
            "photoCountries": photo_countries,
            "files": files_map,
        }
    return data


def detect_color_tag(rel_dir):
    parts = [p.lower() for p in rel_dir.replace("\\", "/").split("/")]
    if "bw" in parts or "b&w" in parts:
        return "b&w"
    if "color" in parts or "colour" in parts:
        return "color"
    return None


def make_slug(rel_dir):
    # ph/nepal/bw -> nepal-bw
    clean = rel_dir.replace("\\", "/").strip("/")
    if clean.startswith("ph/"):
        clean = clean[3:]
    return re.sub(r"[^a-z0-9]+", "-", clean.lower()).strip("-") or "project"


def make_title(rel_dir):
    clean = rel_dir.replace("\\", "/").strip("/")
    if clean.startswith("ph/"):
        clean = clean[3:]
    return clean.replace("/", " / ").lower()



def sync_xml_into_html(pretty_xml):
    """Встраивает актуальный XML в index.html, project.html и info.html для работы по file:// без сервера."""
    xml_body = re.sub(r"</script", "<\\/script", pretty_xml.strip(), flags=re.IGNORECASE)
    block = f'<script id="projects-xml" type="text/xml">\n{xml_body}\n  </script>'
    pattern = re.compile(r'<script\b[^>]*id=["\x27]projects-xml["\x27][^>]*>[\s\S]*?</script>', re.IGNORECASE)
    for name in ("index.html", "project.html", "info.html"):
        hp = os.path.join(ROOT_DIR, name)
        if not os.path.exists(hp):
            continue
        with open(hp, "r", encoding="utf-8") as f:
            content = f.read()
        def _repl(_m, b=block):
            return b
        if pattern.search(content):
            new_content = pattern.sub(_repl, content, count=1)
        else:
            new_content = content.replace('<script src="js/app.js"></script>', block + '\n  <script src="js/app.js"></script>', 1)
        with open(hp, "w", encoding="utf-8") as f:
            f.write(new_content)


def main():
    if not os.path.isdir(PH_DIR):
        print(f"Ошибка: папка {PH_DIR} не найдена.")
        print("Положите update_photos.py в корень сайта рядом с папкой ph/.")
        return

    existing = load_existing_xml(XML_PATH)
    found_dirs = []

    for dirpath, dirnames, filenames in os.walk(PH_DIR):
        dirnames[:] = [d for d in sorted(dirnames) if not d.startswith(".")]
        images = [
            f for f in filenames
            if not f.startswith(".") and os.path.splitext(f)[1].lower() in VALID_EXTS
        ]
        if not images:
            continue

        rel_dir = os.path.relpath(dirpath, ROOT_DIR).replace("\\", "/")
        images_sorted = sorted(images, key=lambda name: name.lower())
        found_dirs.append((rel_dir, images_sorted))

    if not found_dirs:
        print("В папке ph/ не найдено ни одной фотографии.")
        return

    # Сохраняем порядок существующих проектов, новые добавляем в конец
    existing_order = list(existing.keys())
    found_map = dict(found_dirs)
    ordered_dirs = [d for d in existing_order if d in found_map] + [
        d for d, _ in sorted(found_dirs) if d not in existing
    ]

    root = ET.Element("projects")
    for rel_dir in ordered_dirs:
        images_list = found_map[rel_dir]
        count = len(images_list)
        meta = existing.get(rel_dir, {})
        slug = meta.get("slug") or make_slug(rel_dir)
        title = meta.get("title") or make_title(rel_dir)
        manifesto = meta.get("manifesto", "")
        tags = list(meta.get("tags", []))
        countries = list(meta.get("countries", []))

        auto_tag = detect_color_tag(rel_dir)
        if auto_tag and auto_tag not in tags:
            tags.append(auto_tag)

        proj_el = ET.SubElement(
            root,
            "project",
            {
                "slug": slug,
                "title": title,
                "dir": rel_dir,
                "count": str(count),
            },
        )

        tags_el = ET.SubElement(proj_el, "tags")
        for t in tags:
            t_el = ET.SubElement(tags_el, "tag")
            t_el.text = t

        countries_el = ET.SubElement(proj_el, "countries")
        for c in countries:
            c_el = ET.SubElement(countries_el, "country")
            c_el.text = c

        m_el = ET.SubElement(proj_el, "manifesto")
        m_el.text = manifesto

        files_el = ET.SubElement(proj_el, "files")
        for idx_num, fname in enumerate(images_list, start=1):
            f_el = ET.SubElement(files_el, "file", {"id": str(idx_num)})
            f_el.text = fname

        photo_tags = meta.get("photoTags", {})
        if photo_tags:
            pt_root = ET.SubElement(proj_el, "photoTags")
            for fid, tlist in sorted(photo_tags.items(), key=lambda x: int(x[0]) if x[0].isdigit() else x[0]):
                p_el = ET.SubElement(pt_root, "photo", {"id": str(fid)})
                for t in tlist:
                    t_el = ET.SubElement(p_el, "tag")
                    t_el.text = t

        photo_countries = meta.get("photoCountries", {})
        if photo_countries:
            pc_root = ET.SubElement(proj_el, "photoCountries")
            for fid, clist in sorted(photo_countries.items(), key=lambda x: int(x[0]) if x[0].isdigit() else x[0]):
                p_el = ET.SubElement(pc_root, "photo", {"id": str(fid)})
                for c in clist:
                    c_el = ET.SubElement(p_el, "country")
                    c_el.text = c

    xml_str = ET.tostring(root, encoding="utf-8")
    pretty = minidom.parseString(xml_str).toprettyxml(indent="  ", encoding="utf-8").decode("utf-8")
    os.makedirs(os.path.dirname(XML_PATH), exist_ok=True)
    with open(XML_PATH, "w", encoding="utf-8") as f:
        f.write(pretty)

    sync_xml_into_html(pretty)
    print(f"Готово! Обновлён {XML_PATH} и HTML-файлы: проектов — {len(ordered_dirs)}.")


if __name__ == "__main__":
    main()
