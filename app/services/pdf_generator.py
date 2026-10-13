import io
from datetime import date
from typing import Optional
from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
    KeepTogether,
    HRFlowable,
)
from app.schemas.odoo import StatementData
from app.config import settings


class SOAReportGenerator:
    """Generates professional Statement of Account (SOA) PDF documents."""

    def __init__(self, data: StatementData):
        self.data = data

    def generate_pdf(self) -> bytes:
        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=letter,
            rightMargin=36,
            leftMargin=36,
            topMargin=36,
            bottomMargin=36,
        )

        styles = getSampleStyleSheet()

        # Custom typography styles
        title_style = ParagraphStyle(
            "DocTitle",
            parent=styles["Heading1"],
            fontSize=20,
            leading=24,
            textColor=colors.HexColor("#1A365D"),
            fontName="Helvetica-Bold",
        )
        subtitle_style = ParagraphStyle(
            "DocSubTitle",
            parent=styles["Normal"],
            fontSize=9,
            leading=12,
            textColor=colors.HexColor("#718096"),
        )
        company_style = ParagraphStyle(
            "CompanyInfo",
            parent=styles["Normal"],
            fontSize=9,
            leading=13,
            textColor=colors.HexColor("#2D3748"),
            alignment=2,  # Right aligned
        )
        section_heading = ParagraphStyle(
            "SectionHeading",
            parent=styles["Heading2"],
            fontSize=11,
            leading=15,
            textColor=colors.HexColor("#1A365D"),
            fontName="Helvetica-Bold",
            spaceAfter=6,
        )
        body_style = ParagraphStyle(
            "Body",
            parent=styles["Normal"],
            fontSize=9,
            leading=12,
            textColor=colors.HexColor("#2D3748"),
        )
        body_bold = ParagraphStyle(
            "BodyBold",
            parent=styles["Normal"],
            fontSize=9,
            leading=12,
            fontName="Helvetica-Bold",
            textColor=colors.HexColor("#1A365D"),
        )
        table_header_style = ParagraphStyle(
            "TableHeader",
            parent=styles["Normal"],
            fontSize=8,
            leading=10,
            fontName="Helvetica-Bold",
            textColor=colors.white,
        )
        table_cell_style = ParagraphStyle(
            "TableCell",
            parent=styles["Normal"],
            fontSize=8,
            leading=11,
            textColor=colors.HexColor("#2D3748"),
        )
        table_cell_right = ParagraphStyle(
            "TableCellRight",
            parent=table_cell_style,
            alignment=2,
        )

        story = []

        # 1. Header (Title on left, Company on right)
        header_table_data = [
            [
                Paragraph("<b>STATEMENT OF ACCOUNT</b>", title_style),
                Paragraph(
                    f"<b>{settings.COMPANY_NAME}</b><br/>"
                    f"{settings.COMPANY_ADDRESS}<br/>"
                    f"Email: {settings.COMPANY_EMAIL}<br/>"
                    f"Phone: {settings.COMPANY_PHONE}",
                    company_style,
                ),
            ]
        ]
        header_table = Table(header_table_data, colWidths=[280, 260])
        header_table.setStyle(
            TableStyle([
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
            ])
        )
        story.append(header_table)
        story.append(HRFlowable(width="100%", thickness=1.5, color=colors.HexColor("#CBD5E0"), spaceAfter=14))

        # 2. Customer Information & Statement Summary Box
        customer_info_html = (
            f"<b>Bill To:</b><br/>"
            f"<b>{self.data.partner_name}</b><br/>"
            f"{self.data.partner_street or ''}<br/>"
            f"{self.data.partner_city or ''} {self.data.partner_country or ''}<br/>"
            f"Email: {self.data.partner_email or 'N/A'}<br/>"
            f"Tax ID / VAT: {self.data.partner_vat or 'N/A'}"
        )

        summary_box_html = (
            f"<b>Statement Date:</b> {self.data.statement_date}<br/>"
            f"<b>Customer ID:</b> #{self.data.partner_id}<br/>"
            f"<b>Currency:</b> {self.data.currency_code}<br/>"
            f"<b>Total Invoiced:</b> {self.data.currency_symbol}{self.data.total_invoiced:,.2f}<br/>"
            f"<b>Total Paid:</b> {self.data.currency_symbol}{self.data.total_paid:,.2f}<br/>"
            f"<font color='#C53030'><b>Total Outstanding:</b> {self.data.currency_symbol}{self.data.total_residual:,.2f}</font>"
        )

        cust_table = Table(
            [
                [
                    Paragraph(customer_info_html, body_style),
                    Paragraph(summary_box_html, body_style),
                ]
            ],
            colWidths=[300, 240],
        )
        cust_table.setStyle(
            TableStyle([
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BACKGROUND", (1, 0), (1, 0), colors.HexColor("#F7FAFC")),
                ("BOX", (1, 0), (1, 0), 1, colors.HexColor("#E2E8F0")),
                ("PADDING", (1, 0), (1, 0), 8),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 14),
            ])
        )
        story.append(cust_table)
        story.append(Spacer(1, 10))

        # 3. Invoices Table
        story.append(Paragraph("<b>Outstanding Invoices & Transactions</b>", section_heading))

        inv_headers = [
            Paragraph("Invoice / Ref", table_header_style),
            Paragraph("Date", table_header_style),
            Paragraph("Due Date", table_header_style),
            Paragraph("Status", table_header_style),
            Paragraph("Amount", ParagraphStyle("TR1", parent=table_header_style, alignment=2)),
            Paragraph("Paid", ParagraphStyle("TR2", parent=table_header_style, alignment=2)),
            Paragraph("Balance Due", ParagraphStyle("TR3", parent=table_header_style, alignment=2)),
        ]
        inv_rows = [inv_headers]

        if not self.data.invoices:
            inv_rows.append([
                Paragraph("<i>No outstanding invoices found. Account is fully settled.</i>", table_cell_style),
                Paragraph("", table_cell_style),
                Paragraph("", table_cell_style),
                Paragraph("", table_cell_style),
                Paragraph("", table_cell_style),
                Paragraph("", table_cell_style),
                Paragraph(f"{self.data.currency_symbol}0.00", table_cell_right),
            ])
        else:
            for inv in self.data.invoices:
                status_color = "#C53030" if inv.is_overdue else "#2B6CB0"
                status_label = f"<font color='{status_color}'>{'Overdue (' + str(inv.days_overdue) + 'd)' if inv.is_overdue else 'Current'}</font>"

                inv_rows.append([
                    Paragraph(inv.name, table_cell_style),
                    Paragraph(inv.invoice_date or "-", table_cell_style),
                    Paragraph(inv.invoice_date_due or "-", table_cell_style),
                    Paragraph(status_label, table_cell_style),
                    Paragraph(f"{self.data.currency_symbol}{inv.amount_total:,.2f}", table_cell_right),
                    Paragraph(f"{self.data.currency_symbol}{inv.amount_paid:,.2f}", table_cell_right),
                    Paragraph(f"<b>{self.data.currency_symbol}{inv.amount_residual:,.2f}</b>", table_cell_right),
                ])

        # Totals Row
        inv_rows.append([
            Paragraph("<b>TOTAL OUTSTANDING</b>", table_cell_style),
            Paragraph("", table_cell_style),
            Paragraph("", table_cell_style),
            Paragraph("", table_cell_style),
            Paragraph(f"<b>{self.data.currency_symbol}{self.data.total_invoiced:,.2f}</b>", table_cell_right),
            Paragraph(f"<b>{self.data.currency_symbol}{self.data.total_paid:,.2f}</b>", table_cell_right),
            Paragraph(f"<b>{self.data.currency_symbol}{self.data.total_residual:,.2f}</b>", table_cell_right),
        ])

        col_widths = [110, 65, 65, 75, 75, 75, 75]
        inv_table = Table(inv_rows, colWidths=col_widths, repeatRows=1)
        inv_table.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1A365D")),
                ("ALIGN", (0, 0), (-1, -1), "LEFT"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("GRID", (0, 0), (-1, -2), 0.5, colors.HexColor("#E2E8F0")),
                # Highlight total row
                ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#EDF2F7")),
                ("LINEABOVE", (0, -1), (-1, -1), 1.5, colors.HexColor("#2B6CB0")),
            ])
        )
        story.append(inv_table)
        story.append(Spacer(1, 14))

        # 4. Aging Summary Table
        story.append(Paragraph("<b>Aging Analysis</b>", section_heading))

        aging_headers = [
            Paragraph("Current", ParagraphStyle("AH1", parent=table_header_style, alignment=1)),
            Paragraph("1 - 30 Days", ParagraphStyle("AH2", parent=table_header_style, alignment=1)),
            Paragraph("31 - 60 Days", ParagraphStyle("AH3", parent=table_header_style, alignment=1)),
            Paragraph("61 - 90 Days", ParagraphStyle("AH4", parent=table_header_style, alignment=1)),
            Paragraph("90+ Days", ParagraphStyle("AH5", parent=table_header_style, alignment=1)),
            Paragraph("Total Balance", ParagraphStyle("AH6", parent=table_header_style, alignment=1)),
        ]

        aging_data_row = [
            Paragraph(f"{self.data.currency_symbol}{self.data.aging.current:,.2f}", ParagraphStyle("AC1", parent=table_cell_style, alignment=1)),
            Paragraph(f"{self.data.currency_symbol}{self.data.aging.days_1_30:,.2f}", ParagraphStyle("AC2", parent=table_cell_style, alignment=1)),
            Paragraph(f"{self.data.currency_symbol}{self.data.aging.days_31_60:,.2f}", ParagraphStyle("AC3", parent=table_cell_style, alignment=1)),
            Paragraph(f"{self.data.currency_symbol}{self.data.aging.days_61_90:,.2f}", ParagraphStyle("AC4", parent=table_cell_style, alignment=1)),
            Paragraph(f"{self.data.currency_symbol}{self.data.aging.days_90_plus:,.2f}", ParagraphStyle("AC5", parent=table_cell_style, alignment=1)),
            Paragraph(f"<b>{self.data.currency_symbol}{self.data.aging.total_due:,.2f}</b>", ParagraphStyle("AC6", parent=table_cell_style, alignment=1)),
        ]

        aging_table = Table([aging_headers, aging_data_row], colWidths=[90, 90, 90, 90, 90, 90])
        aging_table.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#2B6CB0")),
                ("BACKGROUND", (0, 1), (-1, 1), colors.HexColor("#F7FAFC")),
                ("BOX", (0, 0), (-1, -1), 1, colors.HexColor("#CBD5E0")),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E2E8F0")),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ])
        )
        story.append(aging_table)
        story.append(Spacer(1, 14))

        # 5. Payment Details / Footer
        footer_block = [
            HRFlowable(width="100%", thickness=1, color=colors.HexColor("#CBD5E0"), spaceAfter=8),
            Paragraph("<b>Payment Instructions:</b>", body_bold),
            Paragraph(settings.COMPANY_PAYMENT_TERMS, subtitle_style),
            Spacer(1, 4),
            Paragraph("<b>Bank Wire Details:</b>", body_bold),
            Paragraph(settings.COMPANY_BANK_DETAILS.replace("\n", "<br/>"), subtitle_style),
            Spacer(1, 4),
            Paragraph(
                "<i>Please quote your Customer ID and invoice numbers when making payment. For billing inquiries, contact us at "
                f"{settings.COMPANY_EMAIL}. Thank you for your business!</i>",
                subtitle_style,
            ),
        ]
        story.append(KeepTogether(footer_block))

        doc.build(story)
        buffer.seek(0)
        return buffer.getvalue()


def generate_soa_pdf(data: StatementData) -> bytes:
    generator = SOAReportGenerator(data)
    return generator.generate_pdf()
