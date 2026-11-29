"""本地静态服务器（禁用缓存），配合 start-game.bat 使用。

python -m http.server 会让浏览器缓存旧文件，改完代码后仍加载旧模块
（典型报错：editor.setOptions is not a function、reading 'checked'）。
这里为所有响应加上 no-store，保证每次刷新都拿到最新文件。

注意：本脚本必须放在完整解压后的游戏文件夹里运行。
若在当前目录找不到 index.html（例如直接在压缩包里双击运行，
压缩软件只解压了这一个文件到临时目录），会在网页上给出提示。
"""

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import sys

PORT = int(os.environ.get("PORT", "8123"))

HELP_PAGE = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>游戏文件不完整</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
       background:#11151f;color:#e8edf7;font:16px/1.8 "Microsoft YaHei",system-ui,sans-serif;padding:24px}
  .box{max-width:660px;background:#1a2130;border:1px solid #2b3648;border-radius:14px;padding:28px 32px}
  h1{margin:0 0 14px;font-size:22px;color:#ff7a5c}
  ol{padding-left:22px} li{margin:6px 0}
  code{background:#0d1220;padding:2px 6px;border-radius:4px;color:#7fd7ff}
  .tip{margin-top:18px;padding:12px 14px;background:#0d1220;border-left:3px solid #3d8bfd;
       border-radius:6px;font-size:14px;color:#a9b7cc}
</style>
</head>
<body>
<div class="box">
  <h1>找不到游戏文件 index.html</h1>
  <p>服务器已经启动，但它所在的文件夹里没有 <code>index.html</code>，所以进不了游戏。</p>
  <p>最常见的原因：<b>直接在压缩包里双击运行了 serve.py / start-game.bat</b>。
     压缩软件只把被双击的那一个文件解压到了临时目录，游戏的其他文件都不在那里。</p>
  <ol>
    <li>关闭这个网页和黑色的服务器窗口；</li>
    <li>用压缩软件把 <code>赛车-源代码.zip</code> <b>完整解压</b>到一个文件夹；</li>
    <li>打开解压出来的文件夹（里面能看到 index.html、src、vendor 等）；</li>
    <li>再双击其中的 <code>start-game.bat</code>。</li>
  </ol>
  <div class="tip">不想解压也行：压缩包里的「赛车-单机版.html」可以直接双击打开，
       不需要服务器，也不需要任何环境。</div>
</div>
</body>
</html>"""


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def list_directory(self, path):
        # 目录里没有 index.html 时，不显示空白目录列表，而是给出原因和解决办法
        body = HELP_PAGE.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        return None


def main():
    root = os.path.dirname(os.path.abspath(__file__))
    os.chdir(root)
    if not os.path.isfile(os.path.join(root, "index.html")):
        print("=" * 60)
        print("  警告: 当前文件夹里没有 index.html，无法进入游戏")
        print("  当前文件夹: " + root)
        print("  原因: 多半是直接在压缩包里双击运行的，")
        print("        压缩软件只解压了这一个文件到临时目录。")
        print("  解决: 把压缩包完整解压到文件夹，再双击 start-game.bat")
        print("=" * 60)
    # 绑定 0.0.0.0：本机 127.0.0.1 可用，同一局域网的其他电脑
    # 也能通过本机局域网 IP 访问（如 http://10.135.88.169:8123/）。
    try:
        httpd = ThreadingHTTPServer(("0.0.0.0", PORT), NoCacheHandler)
    except OSError:
        print(f"端口 {PORT} 已被占用，请先关闭旧的服务器窗口。")
        sys.exit(1)
    lan_ip = ""
    try:
        import socket
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        lan_ip = s.getsockname()[0]
        s.close()
    except OSError:
        pass
    print(f"Race game: http://127.0.0.1:{PORT}/  (no-cache)")
    if lan_ip:
        print(f"局域网访问: http://{lan_ip}:{PORT}/  （其他电脑/手机用这个地址）")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
