import html
from pathlib import Path
import streamlit as st

LOGO_PATH = Path(__file__).resolve().parent.parent / "assets" / "logo.png"
PAGE_ICON = str(LOGO_PATH) if LOGO_PATH.exists() else "🥐"


def apply_brand():
    st.markdown("""
    <style>
    :root { color-scheme: light; }
    .stApp { background: #F8F6EF; color: #29251F; }
    [data-testid="stHeader"] { background: rgba(248,246,239,.92); color: #29251F; }
    [data-testid="stSidebar"] { background: #F0EBDD; border-right: 1px solid #E7E0D1; color: #29251F; }
    [data-testid="stSidebar"] h1,
    [data-testid="stSidebar"] h2,
    [data-testid="stSidebar"] h3,
    [data-testid="stSidebar"] p,
    [data-testid="stSidebar"] span,
    [data-testid="stSidebarNav"] a,
    [data-testid="stSidebarNav"] span {
        color: #29251F !important;
    }
    [data-testid="stSidebarHeader"] {
        position: relative;
        height: auto;
        min-height: 4.5rem;
        padding: 0.75rem 1rem 0.5rem;
        justify-content: center !important;
        align-items: center;
    }
    [data-testid="stSidebarCollapseButton"] {
        position: absolute;
        right: 0.5rem;
        top: 0.75rem;
    }
    [data-testid="stSidebarHeader"] [data-testid="stLogo"] {
        height: 4.5rem;
        width: auto;
        max-width: 100%;
        margin: 0 auto;
        display: block;
        object-fit: contain;
        background: #FFFFFF;
        border: 1px solid #EAE3D4;
        border-radius: 10px;
        padding: 4px 8px;
    }
    [data-testid="stSidebarNav"] li:first-child {
        text-transform: capitalize;
    }
    h1,h2,h3 { color: #29251F !important; font-family: Georgia, 'Times New Roman', serif !important; }
    [data-testid="stCaptionContainer"],
    [data-testid="stWidgetLabel"],
    [data-testid="stWidgetLabel"] p {
        color: #5C5447 !important;
    }
    [data-baseweb="input"],
    [data-baseweb="base-input"],
    [data-baseweb="select"] > div {
        background-color: #FFFEFA !important;
        color: #29251F !important;
        border-color: #E2DAC8 !important;
    }
    [data-baseweb="input"] input,
    [data-baseweb="base-input"] input,
    [data-baseweb="select"] span {
        color: #29251F !important;
        -webkit-text-fill-color: #29251F !important;
    }
    [data-testid="stMetric"] {
        background: #FFFEFA; border: 1px solid #EAE3D4; padding: 16px 18px;
        border-radius: 14px; box-shadow: 0 2px 8px rgba(40,30,10,.035);
    }
    [data-testid="stMetricLabel"] { color: #746C5D; }
    [data-testid="stMetricValue"] { color: #29251F; }
    .stButton > button, .stDownloadButton > button {
        background: #F6CB27; color: #29251F; border: 1px solid #E6B90C;
        border-radius: 999px; font-weight: 650;
    }
    .stButton > button:hover, .stDownloadButton > button:hover {
        background: #EABD18; color: #29251F; border-color: #D9A900;
    }
    [data-testid="stDataFrame"] { border: 1px solid #EAE3D4; border-radius: 12px; overflow: hidden; }
    [data-testid="stAlert"] { border-radius: 12px; }
    section[data-testid="stMain"] > div { padding-top: 1.5rem; }
    .kbf-insight {
        background: #FFFEFA;
        border: 1px solid #EAE3D4;
        border-left: 4px solid #D9AE1D;
        border-radius: 12px;
        padding: 0.9rem 1.15rem;
        margin: 0.5rem 0 1rem;
        color: #29251F;
        box-shadow: 0 2px 8px rgba(40,30,10,.03);
    }
    .kbf-insight-title {
        font-family: Georgia, 'Times New Roman', serif;
        font-weight: 700;
        font-size: 1rem;
        margin-bottom: 0.4rem;
        color: #29251F;
    }
    .kbf-insight ul {
        margin: 0;
        padding-left: 1.15rem;
        color: #4A4338;
        font-size: 0.92rem;
        line-height: 1.55;
    }
    .kbf-insight li + li { margin-top: 0.25rem; }
    .kbf-insight strong { color: #29251F; }
    </style>
    """, unsafe_allow_html=True)


def insight_box(title: str, points):
    """Render a clean business-insight summary box with safe HTML escaping."""
    items_html = []
    for point in points:
        if not point:
            continue
        if isinstance(point, tuple) and len(point) == 2:
            label, detail = point
            items_html.append(
                f"<li><strong>{html.escape(str(label))}:</strong> {html.escape(str(detail))}</li>"
            )
        else:
            items_html.append(f"<li>{html.escape(str(point))}</li>")
    if not items_html:
        return
    st.markdown(
        f'<div class="kbf-insight">'
        f'<div class="kbf-insight-title">{html.escape(title)}</div>'
        f'<ul>{"".join(items_html)}</ul>'
        f"</div>",
        unsafe_allow_html=True,
    )


def render_chart(fig):
    """Render a Plotly figure with light brand styling independent of browser dark mode."""
    fig.update_layout(
        template="plotly_white",
        paper_bgcolor="#FFFEFA",
        plot_bgcolor="#FFFEFA",
        font_color="#29251F",
        title_font_color="#29251F",
    )
    fig.update_xaxes(gridcolor="#EFE9DC", zerolinecolor="#E2DAC8", tickfont_color="#5C5447", title_font_color="#29251F")
    fig.update_yaxes(gridcolor="#EFE9DC", zerolinecolor="#E2DAC8", tickfont_color="#5C5447", title_font_color="#29251F")
    st.plotly_chart(fig, use_container_width=True, theme=None)


def sidebar_brand():
    if LOGO_PATH.exists():
        st.logo(str(LOGO_PATH), size="large", icon_image=str(LOGO_PATH))
    with st.sidebar:
        st.markdown("### Data")
        if st.button("↻ Muat ulang data", use_container_width=True, key="sidebar_reload_data"):
            st.cache_data.clear()
            st.rerun()
