# 《不知道》V2 高清 300DPI 批量卡面渲染器（零外部依赖，Windows 原生 System.Drawing）
# 用法：powershell -ExecutionPolicy Bypass -File tools\render_v2_cards.ps1
param(
    [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

function HexColor([string]$hex, [int]$alpha = 255) {
    $h = $hex.TrimStart('#')
    $r = [Convert]::ToInt32($h.Substring(0, 2), 16)
    $g = [Convert]::ToInt32($h.Substring(2, 2), 16)
    $b = [Convert]::ToInt32($h.Substring(4, 2), 16)
    return [System.Drawing.Color]::FromArgb($alpha, $r, $g, $b)
}

function New-RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = [Math]::Min($r * 2, [Math]::Min($w, $h))
    if ($d -le 1) {
        $path.AddRectangle((New-Object System.Drawing.RectangleF($x, $y, $w, $h)))
        return $path
    }
    $path.AddArc($x, $y, $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function Draw-OrnateFrame($g, [float]$x, [float]$y, [float]$w, [float]$h, $color, [float]$penW = 2.8, [float]$r = 14) {
    $pen = New-Object System.Drawing.Pen($color, $penW)
    $path = New-RoundedPath $x $y $w $h $r
    $g.DrawPath($pen, $path)
    $path.Dispose()
    $pen.Dispose()

    # 四角金色圆点雕饰
    $brush = New-Object System.Drawing.SolidBrush($color)
    $dot = [Math]::Max(3.5, $penW * 1.4)
    $off = 9
    $pts = @(
        (New-Object System.Drawing.PointF(($x + $off), ($y + $off))),
        (New-Object System.Drawing.PointF(($x + $w - $off), ($y + $off))),
        (New-Object System.Drawing.PointF(($x + $off), ($y + $h - $off))),
        (New-Object System.Drawing.PointF(($x + $w - $off), ($y + $h - $off)))
    )
    foreach ($pt in $pts) {
        $g.FillEllipse($brush, [float]($pt.X - $dot / 2), [float]($pt.Y - $dot / 2), [float]$dot, [float]$dot)
    }
    $brush.Dispose()
}

function Draw-ArcaneWatermark($g, [float]$cx, [float]$cy, [float]$radius, $color, [int]$alpha = 26) {
    $c = [System.Drawing.Color]::FromArgb($alpha, $color.R, $color.G, $color.B)
    $pen = New-Object System.Drawing.Pen($c, 2.2)
    $g.DrawEllipse($pen, $cx - $radius, $cy - $radius, $radius * 2, $radius * 2)
    $r2 = $radius * 0.84
    $pen.DashStyle = [System.Drawing.Drawing2D.DashStyle]::Dash
    $g.DrawEllipse($pen, $cx - $r2, $cy - $r2, $r2 * 2, $r2 * 2)
    $pen.DashStyle = [System.Drawing.Drawing2D.DashStyle]::Solid

    # 八芒双正方形
    $sq = $radius * 0.68
    $g.DrawRectangle($pen, $cx - $sq, $cy - $sq, $sq * 2, $sq * 2)
    $state = $g.Save()
    $g.TranslateTransform($cx, $cy)
    $g.RotateTransform(45)
    $g.DrawRectangle($pen, -$sq, -$sq, $sq * 2, $sq * 2)
    $g.Restore($state)
    $pen.Dispose()
}

function Draw-DiamondDivider($g, [float]$x1, [float]$x2, [float]$y, $color) {
    $mid = ($x1 + $x2) / 2.0
    $pen = New-Object System.Drawing.Pen($color, 1.8)
    $g.DrawLine($pen, $x1, $y, [float]($mid - 14), $y)
    $g.DrawLine($pen, [float]($mid + 14), $y, $x2, $y)
    $pen.Dispose()
    $brush = New-Object System.Drawing.SolidBrush($color)
    $pts = [System.Drawing.PointF[]]@(
        (New-Object System.Drawing.PointF([float]$mid, [float]($y - 6))),
        (New-Object System.Drawing.PointF([float]($mid + 8), [float]$y)),
        (New-Object System.Drawing.PointF([float]$mid, [float]($y + 6))),
        (New-Object System.Drawing.PointF([float]($mid - 8), [float]$y))
    )
    $g.FillPolygon($brush, $pts)
    $brush.Dispose()
}

function Draw-Emblem($g, [string]$kind, [float]$cx, [float]$cy, [float]$size, $mainColor, $darkColor) {
    $st = $g.Save()
    $g.TranslateTransform($cx, $cy)
    $sc = $size / 100.0
    $g.ScaleTransform($sc, $sc)

    # 柔和光环底座
    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(30, $mainColor.R, $mainColor.G, $mainColor.B))
    $g.FillEllipse($bgBrush, -84, -84, 168, 168)
    $bgBrush.Dispose()
    $ringPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(78, $mainColor.R, $mainColor.G, $mainColor.B), 2.2)
    $g.DrawEllipse($ringPen, -74, -74, 148, 148)
    $ringPen.Dispose()

    $fill = New-Object System.Drawing.SolidBrush($mainColor)
    $stroke = New-Object System.Drawing.Pen($darkColor, 4.2)
    $stroke.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $stroke.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $stroke.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $hiPen = New-Object System.Drawing.Pen((HexColor "#fff5de"), 2.8)

    switch ($kind) {
        "sword" {
            $g.RotateTransform(-42)
            $pts = [System.Drawing.PointF[]]@(
                (New-Object System.Drawing.PointF(0, -68)),
                (New-Object System.Drawing.PointF(13, -44)),
                (New-Object System.Drawing.PointF(10, 26)),
                (New-Object System.Drawing.PointF(-10, 26)),
                (New-Object System.Drawing.PointF(-13, -44))
            )
            $g.FillPolygon($fill, $pts); $g.DrawPolygon($stroke, $pts)
            $g.DrawLine($hiPen, 0, -54, 0, 22)
            $g.DrawLine($stroke, -28, 26, 28, 26)
            $g.DrawLine($stroke, 0, 26, 0, 60)
            $g.FillEllipse($fill, -8, 58, 16, 16); $g.DrawEllipse($stroke, -8, 58, 16, 16)
        }
        "dagger" {
            $g.RotateTransform(34)
            $pts = [System.Drawing.PointF[]]@(
                (New-Object System.Drawing.PointF(0, -62)),
                (New-Object System.Drawing.PointF(14, -18)),
                (New-Object System.Drawing.PointF(8, 22)),
                (New-Object System.Drawing.PointF(-8, 22)),
                (New-Object System.Drawing.PointF(-14, -18))
            )
            $g.FillPolygon($fill, $pts); $g.DrawPolygon($stroke, $pts)
            $g.DrawLine($hiPen, 0, -48, 0, 18)
            $g.DrawLine($stroke, -22, 22, 22, 22)
            $g.DrawLine($stroke, 0, 22, 0, 56)
            $g.FillEllipse($fill, -6, 54, 12, 12); $g.DrawEllipse($stroke, -6, 54, 12, 12)
        }
        "chainsaw" {
            $g.RotateTransform(-24)
            $blade = New-RoundedPath -64 -18 92 36 15
            $g.FillPath($fill, $blade); $g.DrawPath($stroke, $blade); $blade.Dispose()
            for ($tx = -52; $tx -le 12; $tx += 14) {
                $g.DrawLine($stroke, $tx, -18, $tx + 5, -28)
                $g.DrawLine($stroke, $tx + 5, -28, $tx + 10, -18)
                $g.DrawLine($stroke, $tx, 18, $tx + 5, 28)
                $g.DrawLine($stroke, $tx + 5, 28, $tx + 10, 18)
            }
            $darkBrush = New-Object System.Drawing.SolidBrush($darkColor)
            $body = New-RoundedPath 16 -26 44 52 8
            $g.FillPath($darkBrush, $body); $g.DrawPath($stroke, $body); $body.Dispose(); $darkBrush.Dispose()
        }
        "shield" {
            $path = New-Object System.Drawing.Drawing2D.GraphicsPath
            $path.AddLine(0, -64, 52, -46)
            $path.AddBezier(52, -46, 52, 18, 26, 48, 0, 68)
            $path.AddBezier(0, 68, -26, 48, -52, 18, -52, -46)
            $path.CloseFigure()
            $g.FillPath($fill, $path); $g.DrawPath($stroke, $path); $path.Dispose()
            $g.DrawLine($hiPen, 0, -48, 0, 48)
            $g.DrawLine($hiPen, -34, -14, 34, -14)
        }
        "bandage" {
            $p1 = New-RoundedPath -20 -54 40 108 8
            $p2 = New-RoundedPath -54 -20 108 40 8
            $g.FillPath($fill, $p1); $g.FillPath($fill, $p2)
            $g.DrawPath($stroke, $p1); $g.DrawPath($stroke, $p2)
            $p1.Dispose(); $p2.Dispose()
            $g.DrawLine($hiPen, -10, -38, 10, -38)
            $g.DrawLine($hiPen, -10, 38, 10, 38)
        }
        "heart" {
            $path = New-Object System.Drawing.Drawing2D.GraphicsPath
            $path.AddBezier(0, 56, -68, 12, -68, -56, -26, -56)
            $path.AddBezier(-26, -56, -6, -56, 0, -32, 0, -24)
            $path.AddBezier(0, -24, 0, -32, 6, -56, 26, -56)
            $path.AddBezier(26, -56, 68, -56, 68, 12, 0, 56)
            $path.CloseFigure()
            $g.FillPath($fill, $path); $g.DrawPath($stroke, $path); $path.Dispose()
        }
        "coin" {
            $g.FillEllipse($fill, -54, -54, 108, 108)
            $g.DrawEllipse($stroke, -54, -54, 108, 108)
            $g.DrawEllipse($hiPen, -42, -42, 84, 84)
            $g.DrawRectangle($hiPen, -14, -14, 28, 28)
        }
        "dice" {
            $g.RotateTransform(-12)
            $box = New-RoundedPath -46 -46 92 92 15
            $g.FillPath($fill, $box); $g.DrawPath($stroke, $box); $box.Dispose()
            $dotB = New-Object System.Drawing.SolidBrush((HexColor "#fff7e5"))
            $dots = @(
                (New-Object System.Drawing.PointF(-22, -22)),
                (New-Object System.Drawing.PointF(22, -22)),
                (New-Object System.Drawing.PointF(0, 0)),
                (New-Object System.Drawing.PointF(-22, 22)),
                (New-Object System.Drawing.PointF(22, 22))
            )
            foreach ($d in $dots) {
                $g.FillEllipse($dotB, [float]($d.X - 8), [float]($d.Y - 8), [float]16, [float]16)
            }
            $dotB.Dispose()
        }
        "hourglass" {
            $g.DrawLine($stroke, -40, -56, 40, -56)
            $g.DrawLine($stroke, -40, 56, 40, 56)
            $pts = [System.Drawing.PointF[]]@(
                (New-Object System.Drawing.PointF(-32, -54)),
                (New-Object System.Drawing.PointF(32, -54)),
                (New-Object System.Drawing.PointF(6, 0)),
                (New-Object System.Drawing.PointF(32, 54)),
                (New-Object System.Drawing.PointF(-32, 54)),
                (New-Object System.Drawing.PointF(-6, 0))
            )
            $g.FillPolygon($fill, $pts); $g.DrawPolygon($stroke, $pts)
        }
        "ban" {
            $banPen = New-Object System.Drawing.Pen($mainColor, 11)
            $g.DrawEllipse($banPen, -50, -50, 100, 100)
            $g.DrawLine($banPen, -35, -35, 35, 35)
            $banPen.Dispose()
            $g.DrawEllipse($stroke, -58, -58, 116, 116)
        }
        "bomb" {
            $g.FillEllipse($fill, -48, -32, 92, 92)
            $g.DrawEllipse($stroke, -48, -32, 92, 92)
            $g.DrawBezier($stroke, 12, -26, 26, -54, 42, -54, 54, -44)
            $spark = New-Object System.Drawing.Pen((HexColor "#e08c20"), 4)
            for ($i = 0; $i -lt 6; $i++) {
                $a = $i * [Math]::PI / 3.0
                $g.DrawLine($spark, [float](54 + [Math]::Cos($a)*6), [float](-44 + [Math]::Sin($a)*6), [float](54 + [Math]::Cos($a)*18), [float](-44 + [Math]::Sin($a)*18))
            }
            $spark.Dispose()
        }
        "scale" {
            $g.DrawLine($stroke, 0, -56, 0, 54)
            $g.DrawLine($stroke, -32, 54, 32, 54)
            $g.DrawLine($stroke, -54, -34, 54, -34)
            foreach ($px in @(-48, 48)) {
                $g.DrawLine($stroke, $px, -34, $px - 18, 12)
                $g.DrawLine($stroke, $px, -34, $px + 18, 12)
                $g.FillPie($fill, $px - 22, -10, 44, 44, 0, 180)
                $g.DrawPie($stroke, $px - 22, -10, 44, 44, 0, 180)
            }
        }
        "crown" {
            $pts = [System.Drawing.PointF[]]@(
                (New-Object System.Drawing.PointF(-52, 32)),
                (New-Object System.Drawing.PointF(-60, -24)),
                (New-Object System.Drawing.PointF(-22, 2)),
                (New-Object System.Drawing.PointF(0, -48)),
                (New-Object System.Drawing.PointF(22, 2)),
                (New-Object System.Drawing.PointF(60, -24)),
                (New-Object System.Drawing.PointF(52, 32))
            )
            $g.FillPolygon($fill, $pts); $g.DrawPolygon($stroke, $pts)
            $g.FillRectangle($fill, -52, 36, 104, 14); $g.DrawRectangle($stroke, -52, 36, 104, 14)
        }
        default {
            # 八芒星
            $pts = New-Object System.Collections.Generic.List[System.Drawing.PointF]
            for ($i = 0; $i -lt 8; $i++) {
                $rr = if ($i % 2 -eq 0) { 62 } else { 22 }
                $a = $i * [Math]::PI / 4.0 - [Math]::PI / 2.0
                $pts.Add((New-Object System.Drawing.PointF([float]([Math]::Cos($a) * $rr), [float]([Math]::Sin($a) * $rr))))
            }
            $arr = $pts.ToArray()
            $g.FillPolygon($fill, $arr); $g.DrawPolygon($stroke, $arr)
            $dotB = New-Object System.Drawing.SolidBrush((HexColor "#fff7e3"))
            $g.FillEllipse($dotB, -10, -10, 20, 20)
            $dotB.Dispose()
        }
    }

    $hiPen.Dispose(); $stroke.Dispose(); $fill.Dispose()
    $g.Restore($st)
}

function Get-RoleInfo($card, [string]$cat) {
    $text = "$($card.name) $($card.effect)"
    if ($cat -eq "basic" -or $card.tier -eq "basic") {
        return @{ key = "basic"; accent = "#6e6559"; dark = "#453e35"; soft = "#ebe4d6"; badge = "基础" }
    }
    if ($cat -eq "ability") {
        return @{ key = "ability"; accent = "#723f9e"; dark = "#452066"; soft = "#ede0f7"; badge = "能力" }
    }
    if ($cat -eq "event") {
        return @{ key = "event"; accent = "#8f5b28"; dark = "#583412"; soft = "#f4e6d2"; badge = "命运事件" }
    }
    if ($card.id -in @("item_buzhun","item_guanqiantouzi","item_yuchujingren","item_jiedai","item_zhekouquan") -or $text -match "不准|取消|乐不思蜀|语出惊人|灌铅") {
        return @{ key = "reaction"; accent = "#5b4299"; dark = "#392569"; soft = "#e6dff5"; badge = "道具 · 响应" }
    }
    if ($text -match "造成.*伤害|炸弹|电锯|小刀|剑|匕首|丧钟|科学佬|拼点|猜拳|轮盘赌") {
        return @{ key = "attack"; accent = "#a8342b"; dark = "#6d1b15"; soft = "#f4deda"; badge = "道具 · 攻击" }
    }
    if ($text -match "护甲|盾|烟雾|防止.*伤害") {
        return @{ key = "defense"; accent = "#2c6699"; dark = "#194063"; soft = "#dce9f5"; badge = "道具 · 防御" }
    }
    if ($text -match "恢复.*生命|绷带|治疗|临时生命") {
        return @{ key = "heal"; accent = "#2c7d4f"; dark = "#1a5232"; soft = "#dbf0e3"; badge = "道具 · 回复" }
    }
    return @{ key = "economy"; accent = "#b7811f"; dark = "#7a520b"; soft = "#f6ebd0"; badge = "道具 · 功能" }
}

function Get-EmblemKind($card, [string]$cat) {
    $text = "$($card.name) $($card.effect)"
    if ($text -match "电锯") { return "chainsaw" }
    if ($text -match "匕首|小刀|磨刀") { return "dagger" }
    if ($text -match "剑|巨武器|破甲" -and $text -notmatch "赌") { return "sword" }
    if ($text -match "护甲|盾|烟雾|沙防|蜷身|龟甲|翻滚") { return "shield" }
    if ($text -match "绷带|治疗") { return "bandage" }
    if ($text -match "生命|恢复") { return "heart" }
    if ($text -match "炸弹") { return "bomb" }
    if ($text -match "不准|取消|乐不思蜀|随从") { return "ban" }
    if ($text -match "平衡") { return "scale" }
    if ($text -match "骰|赌|拼点|猜拳|读博|轮盘|优势") { return "dice" }
    if ($text -match "幻世|观星|加速|动作|刷新") { return "hourglass" }
    if ($text -match "垄断|会员|购物车") { return "crown" }
    if ($text -match "金币|借贷|折扣|印刷|返利|自立|顺子") { return "coin" }
    if ($text -match "造成.*伤害") { return "sword" }
    return "star"
}

function Draw-FitText($g, [string]$text, [System.Drawing.RectangleF]$rect, [string]$fontName, [float]$maxSize, [float]$minSize, $color, $style, $hAlign, $vAlign) {
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = $hAlign
    $sf.LineAlignment = $vAlign
    $sf.Trimming = [System.Drawing.StringTrimming]::None
    $brush = New-Object System.Drawing.SolidBrush($color)

    $sz = $maxSize
    while ($sz -gt $minSize) {
        $f = New-Object System.Drawing.Font($fontName, $sz, $style, [System.Drawing.GraphicsUnit]::Pixel)
        $measured = $g.MeasureString($text, $f, [int]$rect.Width, $sf)
        if ($measured.Height -le $rect.Height -and $measured.Width -le $rect.Width + 2) {
            $g.DrawString($text, $f, $brush, $rect, $sf)
            $f.Dispose()
            $brush.Dispose(); $sf.Dispose()
            return
        }
        $f.Dispose()
        $sz -= 1.5
    }
    $f = New-Object System.Drawing.Font($fontName, $minSize, $style, [System.Drawing.GraphicsUnit]::Pixel)
    $g.DrawString($text, $f, $brush, $rect, $sf)
    $f.Dispose()
    $brush.Dispose(); $sf.Dispose()
}

function Render-VerticalCard($card, [string]$cat, [string]$outPath) {
    $W = 750; $H = 1050; $pad = 34; $innerW = $W - $pad * 2
    $bmp = New-Object System.Drawing.Bitmap($W, $H)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

    $role = Get-RoleInfo $card $cat
    $accent = HexColor $role.accent
    $dark = HexColor $role.dark
    $soft = HexColor $role.soft
    $isFoil = ([int]$card.cost -ge 6)
    $gold = if ($isFoil) { HexColor "#c89226" } else { HexColor "#b89045" }

    # 羊皮纸渐变底
    $topC = if ($cat -eq "ability") { HexColor "#fbf5fe" } elseif ($role.key -eq "basic") { HexColor "#f8f4ec" } else { HexColor "#fbf4e3" }
    $botC = if ($cat -eq "ability") { HexColor "#eadbf2" } elseif ($role.key -eq "basic") { HexColor "#e6dfd1" } else { HexColor "#ead8b3" }
    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Point(0,0)), (New-Object System.Drawing.Point(0,$H)), $topC, $botC)
    $g.FillRectangle($bgBrush, 0, 0, $W, $H)
    $bgBrush.Dispose()

    # 外金框
    Draw-OrnateFrame $g 18 18 ($W - 36) ($H - 36) $gold $(if ($isFoil) { 4.2 } else { 3.0 }) 16
    if ($isFoil) {
        Draw-OrnateFrame $g 27 27 ($W - 54) ($H - 54) (HexColor "#eccb78") 1.8 12
    }
    if ($cat -eq "ability") {
        Draw-ArcaneWatermark $g ($W / 2.0) ($H * 0.52) 250 $accent 24
    }

    # 1. 顶部标题栏
    $headerH = 92; $headerY = $pad
    $hBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Point([int]$pad, [int]$headerY)), (New-Object System.Drawing.Point([int]($pad + $innerW), [int]$headerY)), $soft, (HexColor "#fffcf5"))
    $hp = New-RoundedPath $pad $headerY $innerW $headerH 8
    $g.FillPath($hBrush, $hp); $hp.Dispose(); $hBrush.Dispose()
    $barBrush = New-Object System.Drawing.SolidBrush($accent)
    $g.FillRectangle($barBrush, $pad + 6, $headerY + 12, 9, $headerH - 24)
    $barBrush.Dispose()
    Draw-OrnateFrame $g $pad $headerY $innerW $headerH $gold 2.2 10

    # 右上角特性微标
    $tags = @()
    if ($card.id -in @("item_shafang","item_dubo","item_neihejiasu")) { $tags += @{ t = "免费"; c = "#2c7d4f" } }
    elseif ($card.id -eq "item_bengdai") { $tags += @{ t = "首张免费"; c = "#2c7d4f" } }
    if ($card.id -in @("item_buzhun","item_guanqiantouzi","item_yuchujingren","item_jiedai","item_zhekouquan")) { $tags += @{ t = "响应"; c = "#5b4299" } }
    if ($card.effect -match "掷.*骰|骰子") { $tags += @{ t = "掷骰"; c = "#a86416" } }

    $rightReserved = 18
    if ($tags.Count -gt 0) {
        $tagFont = New-Object System.Drawing.Font("Microsoft YaHei", 18, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
        $tagSf = New-Object System.Drawing.StringFormat
        $tagSf.Alignment = [System.Drawing.StringAlignment]::Center
        $tagSf.LineAlignment = [System.Drawing.StringAlignment]::Center
        $whiteB = New-Object System.Drawing.SolidBrush((HexColor "#fffdf8"))
        foreach ($tg in $tags) {
            $tw = [Math]::Max(60, [int]($g.MeasureString($tg.t, $tagFont).Width + 18))
            $th = 34
            $tx = $pad + $innerW - $rightReserved - $tw
            $ty = $headerY + ($headerH - $th) / 2.0
            $tp = New-RoundedPath $tx $ty $tw $th 17
            $tb = New-Object System.Drawing.SolidBrush((HexColor $tg.c))
            $g.FillPath($tb, $tp)
            $g.DrawString($tg.t, $tagFont, $whiteB, (New-Object System.Drawing.RectangleF($tx, $ty, $tw, $th)), $tagSf)
            $tp.Dispose(); $tb.Dispose()
            $rightReserved += $tw + 8
        }
        $tagFont.Dispose(); $tagSf.Dispose(); $whiteB.Dispose()
    }

    $titleRect = if ($tags.Count -gt 0) {
        New-Object System.Drawing.RectangleF(($pad + 26), ($headerY + 6), ($innerW - 30 - $rightReserved), ($headerH - 12))
    } else {
        New-Object System.Drawing.RectangleF(($pad + 24), ($headerY + 6), ($innerW - 48), ($headerH - 12))
    }
    $titleAlign = if ($tags.Count -gt 0) { [System.Drawing.StringAlignment]::Near } else { [System.Drawing.StringAlignment]::Center }
    Draw-FitText $g $card.name $titleRect "SimSun" 44 26 (HexColor "#221912") ([System.Drawing.FontStyle]::Bold) $titleAlign ([System.Drawing.StringAlignment]::Center)

    # 2. 中央插画区 + 矢量纹章
    $artY = $headerY + $headerH + 16
    $artH = 384
    $ap = New-RoundedPath $pad $artY $innerW $artH 8
    $artBg = New-Object System.Drawing.SolidBrush((HexColor "#fcf8ee"))
    $g.FillPath($artBg, $ap); $artBg.Dispose(); $ap.Dispose()
    Draw-Emblem $g (Get-EmblemKind $card $cat) ($W / 2.0) ($artY + $artH / 2.0) 215 $accent $dark
    Draw-OrnateFrame $g $pad $artY $innerW $artH $accent 2.2 10

    # 3. 效果区与底栏
    $bodyY = $artY + $artH + 16
    $bodyH = $H - $bodyY - $pad
    $bp = New-RoundedPath $pad $bodyY $innerW $bodyH 8
    $bodyBg = New-Object System.Drawing.SolidBrush((HexColor "#fffdf7" 190))
    $g.FillPath($bodyBg, $bp); $bodyBg.Dispose(); $bp.Dispose()
    Draw-OrnateFrame $g $pad $bodyY $innerW $bodyH $gold 2.2 10

    $hasFlavor = -not [string]::IsNullOrWhiteSpace($card.flavor)
    $flavorH = if ($hasFlavor) { 64 } else { 0 }
    $textRect = New-Object System.Drawing.RectangleF(($pad + 34), ($bodyY + 22), ($innerW - 68), ($bodyH - 122 - $flavorH))
    Draw-FitText $g $card.effect $textRect "Microsoft YaHei" 30 19 (HexColor "#231a12") ([System.Drawing.FontStyle]::Regular) ([System.Drawing.StringAlignment]::Near) ([System.Drawing.StringAlignment]::Center)

    if ($hasFlavor) {
        $fY = $bodyY + $bodyH - 96 - $flavorH + 6
        Draw-DiamondDivider $g ($pad + 54) ($pad + $innerW - 54) $fY (HexColor "#b89045" 145)
        $fRect = New-Object System.Drawing.RectangleF(($pad + 34), ($fY + 10), ($innerW - 68), ($flavorH - 10))
        $flavTxt = [string]$card.flavor
        $flavLine = ([char]0x201C) + $flavTxt.Trim() + ([char]0x201D)
        Draw-FitText $g $flavLine $fRect "KaiTi" 22 16 (HexColor "#6c5842") ([System.Drawing.FontStyle]::Italic) ([System.Drawing.StringAlignment]::Center) ([System.Drawing.StringAlignment]::Center)
    }

    # 左下角功能分类徽章
    $footMidY = $bodyY + $bodyH - 52
    $bFont = New-Object System.Drawing.Font("SimSun", 26, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $bW = [Math]::Max(128, [int]($g.MeasureString($role.badge, $bFont).Width + 38))
    $bH = 52
    $bX = $pad + 22; $bY = $footMidY - $bH / 2.0
    $bPath = New-RoundedPath $bX $bY $bW $bH 8
    $bBrush = New-Object System.Drawing.SolidBrush($accent)
    $bPen = New-Object System.Drawing.Pen((HexColor "#f2d694"), 2.2)
    $g.FillPath($bBrush, $bPath); $g.DrawPath($bPen, $bPath)
    $bSf = New-Object System.Drawing.StringFormat
    $bSf.Alignment = [System.Drawing.StringAlignment]::Center; $bSf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $bTextBrush = New-Object System.Drawing.SolidBrush((HexColor "#fffaf0"))
    $g.DrawString($role.badge, $bFont, $bTextBrush, (New-Object System.Drawing.RectangleF($bX, $bY, $bW, $bH)), $bSf)
    $bPath.Dispose(); $bBrush.Dispose(); $bPen.Dispose(); $bFont.Dispose(); $bSf.Dispose(); $bTextBrush.Dispose()

    # 右下角雕花金币价格圆章
    $cx = $pad + $innerW - 56; $cy = $footMidY; $r = 38
    $cBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Point([int]($cx - $r), [int]($cy - $r))), (New-Object System.Drawing.Point([int]($cx + $r), [int]($cy + $r))), (HexColor "#fff1b8"), (HexColor "#a87216"))
    $g.FillEllipse($cBrush, $cx - $r, $cy - $r, $r * 2, $r * 2)
    $cBrush.Dispose()
    $cPen1 = New-Object System.Drawing.Pen((HexColor "#7a4e08"), 3.0)
    $cPen2 = New-Object System.Drawing.Pen((HexColor "#fff8dc" 180), 1.6)
    $g.DrawEllipse($cPen1, $cx - $r, $cy - $r, $r * 2, $r * 2)
    $g.DrawEllipse($cPen2, $cx - ($r - 6), $cy - ($r - 6), ($r - 6) * 2, ($r - 6) * 2)
    $cPen1.Dispose(); $cPen2.Dispose()

    $costStr = "$($card.cost)"
    $cSize = if ($costStr.Length -ge 2) { 30 } else { 36 }
    Draw-FitText $g $costStr (New-Object System.Drawing.RectangleF(($cx - $r), ($cy - $r + 2), ($r * 2), ($r * 2))) "Georgia" $cSize 22 (HexColor "#382103") ([System.Drawing.FontStyle]::Bold) ([System.Drawing.StringAlignment]::Center) ([System.Drawing.StringAlignment]::Center)

    $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
}

function Render-EventCard($card, [string]$outPath) {
    $W = 1050; $H = 750; $pad = 34; $innerW = $W - $pad * 2
    $bmp = New-Object System.Drawing.Bitmap($W, $H)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

    $accent = HexColor "#8f5b28"
    $gold = HexColor "#b89045"
    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Point(0,0)), (New-Object System.Drawing.Point(0,$H)), (HexColor "#fbf4e3"), (HexColor "#e8d4ad"))
    $g.FillRectangle($bgBrush, 0, 0, $W, $H); $bgBrush.Dispose()
    Draw-OrnateFrame $g 18 18 ($W - 36) ($H - 36) $gold 3.2 16

    # 左上标题卷轴
    $topH = 88
    $titleW = [Math]::Min(460, [Math]::Max(260, $card.name.Length * 46 + 90))
    $tp = New-RoundedPath $pad $pad $titleW $topH 8
    $tb = New-Object System.Drawing.SolidBrush((HexColor "#f4e6d2"))
    $g.FillPath($tb, $tp); $tp.Dispose(); $tb.Dispose()
    Draw-OrnateFrame $g $pad $pad $titleW $topH $gold 2.4 10
    Draw-FitText $g $card.name (New-Object System.Drawing.RectangleF(($pad + 16), ($pad + 6), ($titleW - 32), ($topH - 12))) "SimSun" 44 26 (HexColor "#221912") ([System.Drawing.FontStyle]::Bold) ([System.Drawing.StringAlignment]::Center) ([System.Drawing.StringAlignment]::Center)

    # 右上事件标签
    $tagW = 166; $tagH = 48; $tagX = $pad + $innerW - $tagW; $tagY = $pad + ($topH - $tagH) / 2.0
    $ep = New-RoundedPath $tagX $tagY $tagW $tagH 24
    $eb = New-Object System.Drawing.SolidBrush($accent)
    $epen = New-Object System.Drawing.Pen($gold, 2.0)
    $g.FillPath($eb, $ep); $g.DrawPath($epen, $ep); $ep.Dispose(); $eb.Dispose(); $epen.Dispose()
    Draw-FitText $g "命运事件" (New-Object System.Drawing.RectangleF($tagX, $tagY, $tagW, $tagH)) "SimSun" 24 18 (HexColor "#fff9ee") ([System.Drawing.FontStyle]::Bold) ([System.Drawing.StringAlignment]::Center) ([System.Drawing.StringAlignment]::Center)

    # 上半剧情框
    $flavY = $pad + $topH + 18; $flavH = 248
    $fp = New-RoundedPath $pad $flavY $innerW $flavH 8
    $fb = New-Object System.Drawing.SolidBrush((HexColor "#fffdf6" 185))
    $g.FillPath($fb, $fp); $fp.Dispose(); $fb.Dispose()
    Draw-OrnateFrame $g $pad $flavY $innerW $flavH $gold 2.2 10
    Draw-FitText $g $card.flavor (New-Object System.Drawing.RectangleF(($pad + 38), ($flavY + 20), ($innerW - 76), ($flavH - 40))) "KaiTi" 31 20 (HexColor "#4e3e2c") ([System.Drawing.FontStyle]::Regular) ([System.Drawing.StringAlignment]::Near) ([System.Drawing.StringAlignment]::Center)

    # 下半选项效果区
    $effY = $flavY + $flavH + 18; $effH = $H - $effY - $pad
    $efp = New-RoundedPath $pad $effY $innerW $effH 8
    $efb = New-Object System.Drawing.SolidBrush((HexColor "#fffef9" 220))
    $g.FillPath($efb, $efp); $efp.Dispose(); $efb.Dispose()
    Draw-OrnateFrame $g $pad $effY $innerW $effH $gold 2.2 10
    Draw-FitText $g $card.effect (New-Object System.Drawing.RectangleF(($pad + 34), ($effY + 18), ($innerW - 68), ($effH - 36))) "Microsoft YaHei" 27 17 (HexColor "#221912") ([System.Drawing.FontStyle]::Regular) ([System.Drawing.StringAlignment]::Near) ([System.Drawing.StringAlignment]::Center)

    $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
}

function Render-CardBack([string]$title, [string]$sub, [string]$emblem, [string]$accentHex, [string]$darkHex, [bool]$isHoriz, [string]$outPath) {
    $W = if ($isHoriz) { 1050 } else { 750 }
    $H = if ($isHoriz) { 750 } else { 1050 }
    $bmp = New-Object System.Drawing.Bitmap($W, $H)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

    $accent = HexColor $accentHex
    $dark = HexColor $darkHex
    $gold = HexColor "#b89045"
    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Point(0,0)), (New-Object System.Drawing.Point(0,$H)), (HexColor "#fbf4e3"), (HexColor "#e8d3aa"))
    $g.FillRectangle($bgBrush, 0, 0, $W, $H); $bgBrush.Dispose()

    Draw-OrnateFrame $g 18 18 ($W - 36) ($H - 36) $gold 3.6 18
    Draw-OrnateFrame $g 42 42 ($W - 84) ($H - 84) $accent 2.2 22
    Draw-ArcaneWatermark $g ($W / 2.0) ($H / 2.0) ([Math]::Min($W, $H) * 0.36) $accent 42

    $cx = $W / 2.0; $cy = $H / 2.0
    Draw-Emblem $g $emblem $cx ($cy - 92) 136 $accent $dark
    Draw-DiamondDivider $g ($cx - 190) ($cx + 190) ($cy + 24) $gold
    Draw-FitText $g $title (New-Object System.Drawing.RectangleF(($cx - 260), ($cy + 40), 520, 120)) "SimSun" 86 52 $dark ([System.Drawing.FontStyle]::Bold) ([System.Drawing.StringAlignment]::Center) ([System.Drawing.StringAlignment]::Center)
    Draw-DiamondDivider $g ($cx - 190) ($cx + 190) ($cy + 172) $gold
    Draw-FitText $g $sub (New-Object System.Drawing.RectangleF(($cx - 260), ($cy + 186), 520, 44)) "Georgia" 21 16 (HexColor "#7c6035") ([System.Drawing.FontStyle]::Bold) ([System.Drawing.StringAlignment]::Center) ([System.Drawing.StringAlignment]::Center)

    $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
}

# 读取全部 JSON 并批量渲染
$dataDir = Join-Path $ProjectRoot "data"
$cardsDir = Join-Path $ProjectRoot "static\cards"

$items = Get-Content -Raw -Encoding UTF8 (Join-Path $dataDir "items.json") | ConvertFrom-Json
$abilities = Get-Content -Raw -Encoding UTF8 (Join-Path $dataDir "abilities.json") | ConvertFrom-Json
$events = Get-Content -Raw -Encoding UTF8 (Join-Path $dataDir "events.json") | ConvertFrom-Json

$count = 0
foreach ($c in $items) {
    $cat = if ($c.tier -eq "basic") { "basic" } else { "item" }
    Render-VerticalCard $c $cat (Join-Path $cardsDir ("items\" + $c.file))
    $count++
}
foreach ($c in $abilities) {
    Render-VerticalCard $c "ability" (Join-Path $cardsDir ("abilities\" + $c.file))
    $count++
}
foreach ($c in $events) {
    Render-EventCard $c (Join-Path $cardsDir ("events\" + $c.file))
    $count++
}

# 同步渲染三款牌背
Render-CardBack "商店" "SHOP DECK · BUZHIDAO" "scale" "#b7811f" "#6e490c" $false (Join-Path $cardsDir "items\牌背.png")
Render-CardBack "能力" "ABILITY DECK · BUZHIDAO" "star" "#723f9e" "#452066" $false (Join-Path $cardsDir "abilities\牌背.png")
Render-CardBack "事件" "EVENT DECK · BUZHIDAO" "hourglass" "#8f5b28" "#583412" $true (Join-Path $cardsDir "events\ChatGPT Image 2026年8月10日 16_09_39.png")
$count += 3

Write-Output "RENDERED_OK=$count"
