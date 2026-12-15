from game_host.webserver import create_app


def test_serves_files(tmp_path):
    (tmp_path / "index.html").write_text("hi")
    (tmp_path / "a.js").write_text("1")
    c = create_app(str(tmp_path)).test_client()
    assert c.get("/").data == b"hi"
    assert c.get("/a.js").data == b"1"
    assert c.get("/missing.js").status_code == 404
    assert c.get("/api/health").get_json() == {"ok": True}
    assert c.get("/a.js").headers["Cache-Control"] == "no-cache"
