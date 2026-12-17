.method private static renderBar()V
    .locals 12

    .line 894
    sget-object v0, Lcom/tigeriq/v44/V44UiBridge;->overlay:Landroid/widget/FrameLayout;

    if-eqz v0, :cond_8

    sget-object v0, Lcom/tigeriq/v44/V44UiBridge;->activity:Landroid/app/Activity;

    if-eqz v0, :cond_8

    sget-object v0, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    if-nez v0, :cond_0

    goto/16 :goto_5

    .line 895
    :cond_0
    new-instance v0, Ljava/util/HashMap;

    invoke-direct {v0}, Ljava/util/HashMap;-><init>()V

    .line 896
    invoke-static {}, Lcom/tigeriq/v44/V44UiBridge;->sessions()Ljava/util/List;

    move-result-object v1

    invoke-interface {v1}, Ljava/util/List;->iterator()Ljava/util/Iterator;

    move-result-object v1

    :goto_0
    invoke-interface {v1}, Ljava/util/Iterator;->hasNext()Z

    move-result v2

    if-eqz v2, :cond_2

    invoke-interface {v1}, Ljava/util/Iterator;->next()Ljava/lang/Object;

    move-result-object v2

    .line 897
    invoke-static {v2}, Lcom/tigeriq/v44/V44UiBridge;->id(Ljava/lang/Object;)Ljava/lang/String;

    move-result-object v3

    .line 898
    invoke-virtual {v3}, Ljava/lang/String;->length()I

    move-result v4

    if-lez v4, :cond_1

    invoke-interface {v0, v3, v2}, Ljava/util/Map;->put(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;

    .line 899
    :cond_1
    goto :goto_0

    .line 902
    :cond_2
    sget-object v1, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v1}, Landroid/widget/LinearLayout;->removeAllViews()V

    .line 903
    const/4 v1, 0x0

    move v2, v1

    :goto_1
    const/4 v3, 0x5

    if-ge v2, v3, :cond_7

    .line 904
    nop

    .line 905
    sget-object v3, Lcom/tigeriq/v44/V44UiBridge;->slotIds:[Ljava/lang/String;

    aget-object v3, v3, v2

    .line 906
    if-eqz v3, :cond_3

    invoke-virtual {v3}, Ljava/lang/String;->isEmpty()Z

    move-result v4

    if-nez v4, :cond_3

    invoke-interface {v0, v3}, Ljava/util/Map;->get(Ljava/lang/Object;)Ljava/lang/Object;

    move-result-object v3

    goto :goto_2

    :cond_3
    const/4 v3, 0x0

    .line 908
    :goto_2
    new-instance v4, Landroid/widget/LinearLayout;

    sget-object v5, Lcom/tigeriq/v44/V44UiBridge;->activity:Landroid/app/Activity;

    invoke-direct {v4, v5}, Landroid/widget/LinearLayout;-><init>(Landroid/content/Context;)V

    .line 909
    const/4 v5, 0x1

    invoke-virtual {v4, v5}, Landroid/widget/LinearLayout;->setOrientation(I)V

    .line 910
    const/16 v6, 0x11

    invoke-virtual {v4, v6}, Landroid/widget/LinearLayout;->setGravity(I)V

    .line 911
    invoke-virtual {v4, v5}, Landroid/widget/LinearLayout;->setClickable(Z)V

    .line 912
    invoke-virtual {v4, v5}, Landroid/widget/LinearLayout;->setFocusable(Z)V

    .line 913
    invoke-virtual {v4, v1}, Landroid/widget/LinearLayout;->setBackgroundColor(I)V

    .line 915
    const/4 v7, -0x1

    if-eqz v3, :cond_5

    .line 916
    invoke-static {v3}, Lcom/tigeriq/v44/V44UiBridge;->icon(Ljava/lang/Object;)Landroid/graphics/drawable/Drawable;

    move-result-object v8

    .line 917
    if-eqz v8, :cond_4

    .line 918
    new-instance v9, Landroid/widget/ImageView;

    sget-object v10, Lcom/tigeriq/v44/V44UiBridge;->activity:Landroid/app/Activity;

    invoke-direct {v9, v10}, Landroid/widget/ImageView;-><init>(Landroid/content/Context;)V

    .line 919
    invoke-virtual {v9, v8}, Landroid/widget/ImageView;->setImageDrawable(Landroid/graphics/drawable/Drawable;)V

    .line 920
    sget-object v8, Landroid/widget/ImageView$ScaleType;->FIT_CENTER:Landroid/widget/ImageView$ScaleType;

    invoke-virtual {v9, v8}, Landroid/widget/ImageView;->setScaleType(Landroid/widget/ImageView$ScaleType;)V

    .line 921
    new-instance v8, Landroid/widget/LinearLayout$LayoutParams;

    const/high16 v10, 0x41b00000    # 22.0f

    invoke-static {v10}, Lcom/tigeriq/v44/V44UiBridge;->dp(F)I

    move-result v11

    invoke-static {v10}, Lcom/tigeriq/v44/V44UiBridge;->dp(F)I

    move-result v10

    invoke-direct {v8, v11, v10}, Landroid/widget/LinearLayout$LayoutParams;-><init>(II)V

    .line 922
    iput v6, v8, Landroid/widget/LinearLayout$LayoutParams;->gravity:I

    .line 923
    invoke-virtual {v4, v9, v8}, Landroid/widget/LinearLayout;->addView(Landroid/view/View;Landroid/view/ViewGroup$LayoutParams;)V

    .line 925
    :cond_4
    new-instance v8, Landroid/widget/TextView;

    sget-object v9, Lcom/tigeriq/v44/V44UiBridge;->activity:Landroid/app/Activity;

    invoke-direct {v8, v9}, Landroid/widget/TextView;-><init>(Landroid/content/Context;)V

    .line 926
    invoke-static {v3}, Lcom/tigeriq/v44/V44UiBridge;->name(Ljava/lang/Object;)Ljava/lang/String;

    move-result-object v9

    invoke-virtual {v8, v9}, Landroid/widget/TextView;->setText(Ljava/lang/CharSequence;)V

    .line 927
    invoke-virtual {v8, v7}, Landroid/widget/TextView;->setTextColor(I)V

    .line 928
    const/high16 v9, 0x41180000    # 9.5f

    invoke-virtual {v8, v9}, Landroid/widget/TextView;->setTextSize(F)V

    .line 929
    invoke-virtual {v8, v5}, Landroid/widget/TextView;->setSingleLine(Z)V

    .line 930
    sget-object v5, Landroid/text/TextUtils$TruncateAt;->END:Landroid/text/TextUtils$TruncateAt;

    invoke-virtual {v8, v5}, Landroid/widget/TextView;->setEllipsize(Landroid/text/TextUtils$TruncateAt;)V

    .line 931
    invoke-virtual {v8, v6}, Landroid/widget/TextView;->setGravity(I)V

    .line 932
    new-instance v5, Landroid/widget/LinearLayout$LayoutParams;

    const/high16 v6, 0x41700000    # 15.0f

    invoke-static {v6}, Lcom/tigeriq/v44/V44UiBridge;->dp(F)I

    move-result v6

    invoke-direct {v5, v7, v6}, Landroid/widget/LinearLayout$LayoutParams;-><init>(II)V

    invoke-virtual {v4, v8, v5}, Landroid/widget/LinearLayout;->addView(Landroid/view/View;Landroid/view/ViewGroup$LayoutParams;)V

    .line 933
    goto :goto_3

    .line 934
    :cond_5
    new-instance v5, Landroid/widget/TextView;

    sget-object v8, Lcom/tigeriq/v44/V44UiBridge;->activity:Landroid/app/Activity;

    invoke-direct {v5, v8}, Landroid/widget/TextView;-><init>(Landroid/content/Context;)V

    .line 935
    sget-object v8, Ljava/util/Locale;->US:Ljava/util/Locale;

    add-int/lit8 v9, v2, 0x1

    invoke-static {v9}, Ljava/lang/Integer;->valueOf(I)Ljava/lang/Integer;

    move-result-object v9

    filled-new-array {v9}, [Ljava/lang/Object;

    move-result-object v9

    const-string v10, "+%02d"

    invoke-static {v8, v10, v9}, Ljava/lang/String;->format(Ljava/util/Locale;Ljava/lang/String;[Ljava/lang/Object;)Ljava/lang/String;

    move-result-object v8

    invoke-virtual {v5, v8}, Landroid/widget/TextView;->setText(Ljava/lang/CharSequence;)V

    .line 936
    invoke-virtual {v5, v7}, Landroid/widget/TextView;->setTextColor(I)V

    .line 937
    const/high16 v8, 0x41800000    # 16.0f

    invoke-virtual {v5, v8}, Landroid/widget/TextView;->setTextSize(F)V

    .line 938
    sget-object v8, Landroid/graphics/Typeface;->DEFAULT_BOLD:Landroid/graphics/Typeface;

    invoke-virtual {v5, v8}, Landroid/widget/TextView;->setTypeface(Landroid/graphics/Typeface;)V

    .line 939
    invoke-virtual {v5, v6}, Landroid/widget/TextView;->setGravity(I)V

    .line 940
    new-instance v6, Landroid/widget/LinearLayout$LayoutParams;

    invoke-direct {v6, v7, v7}, Landroid/widget/LinearLayout$LayoutParams;-><init>(II)V

    invoke-virtual {v4, v5, v6}, Landroid/widget/LinearLayout;->addView(Landroid/view/View;Landroid/view/ViewGroup$LayoutParams;)V

    .line 943
    :goto_3
    new-instance v5, Ljava/lang/StringBuilder;

    invoke-direct {v5}, Ljava/lang/StringBuilder;-><init>()V

    const-string v6, "B\u1ed1 c\u1ee5c nhanh "

    invoke-virtual {v5, v6}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object v5

    add-int/lit8 v6, v2, 0x1

    invoke-virtual {v5, v6}, Ljava/lang/StringBuilder;->append(I)Ljava/lang/StringBuilder;

    move-result-object v5

    .line 944
    if-nez v3, :cond_6

    const-string v3, " ch\u01b0a g\u00e1n"

    goto :goto_4

    :cond_6
    new-instance v8, Ljava/lang/StringBuilder;

    invoke-direct {v8}, Ljava/lang/StringBuilder;-><init>()V

    const-string v9, ": "

    invoke-virtual {v8, v9}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object v8

    invoke-static {v3}, Lcom/tigeriq/v44/V44UiBridge;->name(Ljava/lang/Object;)Ljava/lang/String;

    move-result-object v3

    invoke-virtual {v8, v3}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object v3

    invoke-virtual {v3}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object v3

    :goto_4
    invoke-virtual {v5, v3}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object v3

    invoke-virtual {v3}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object v3

    .line 943
    invoke-virtual {v4, v3}, Landroid/widget/LinearLayout;->setContentDescription(Ljava/lang/CharSequence;)V

    .line 945
    new-instance v3, Lcom/tigeriq/v44/V44UiBridge$$ExternalSyntheticLambda16;

    invoke-direct {v3, v2}, Lcom/tigeriq/v44/V44UiBridge$$ExternalSyntheticLambda16;-><init>(I)V

    invoke-virtual {v4, v3}, Landroid/widget/LinearLayout;->setOnClickListener(Landroid/view/View$OnClickListener;)V

    .line 946
    new-instance v3, Lcom/tigeriq/v44/V44UiBridge$$ExternalSyntheticLambda17;

    invoke-direct {v3, v2}, Lcom/tigeriq/v44/V44UiBridge$$ExternalSyntheticLambda17;-><init>(I)V

    invoke-virtual {v4, v3}, Landroid/widget/LinearLayout;->setOnLongClickListener(Landroid/view/View$OnLongClickListener;)V

    .line 948
    new-instance v2, Landroid/widget/LinearLayout$LayoutParams;

    const/high16 v3, 0x3f800000    # 1.0f

    invoke-direct {v2, v1, v7, v3}, Landroid/widget/LinearLayout$LayoutParams;-><init>(IIF)V

    .line 949
    const/high16 v3, 0x40000000    # 2.0f

    invoke-static {v3}, Lcom/tigeriq/v44/V44UiBridge;->dp(F)I

    move-result v5

    iput v5, v2, Landroid/widget/LinearLayout$LayoutParams;->leftMargin:I

    .line 950
    invoke-static {v3}, Lcom/tigeriq/v44/V44UiBridge;->dp(F)I

    move-result v3

    iput v3, v2, Landroid/widget/LinearLayout$LayoutParams;->rightMargin:I

    .line 951
    sget-object v3, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v3, v4, v2}, Landroid/widget/LinearLayout;->addView(Landroid/view/View;Landroid/view/ViewGroup$LayoutParams;)V

    .line 903
    move v2, v6

    goto/16 :goto_1

    .line 954
    :cond_7
    invoke-static {}, Lcom/tigeriq/v44/V44UiBridge;->repositionQuickBar()V

    .line 955
    return-void

    .line 894
    :cond_8
    :goto_5
    return-void
.end method